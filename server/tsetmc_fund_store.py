#!/usr/bin/env python3
"""Persistent TSETMC observations for tradable investment funds."""

import json
from datetime import date, datetime, timedelta, timezone


def positive(value):
    try:
        number = float(value)
        return number if number > 0 else None
    except (TypeError, ValueError):
        return None


def tse_day(value):
    raw = str(value or '').strip()
    if len(raw) != 8 or not raw.isdigit():
        return None
    try:
        return date(int(raw[:4]), int(raw[4:6]), int(raw[6:8])).isoformat()
    except ValueError:
        return None


def aum_day(value, requested):
    """Date of the observation itself, never ingestion day or a future day."""
    try:
        observed = date.fromisoformat(str(value or '')[:10]).isoformat()
        return observed if observed <= requested else None
    except (TypeError, ValueError):
        return None


def prefer_tsetmc_aum(direct_value, direct_date, tse_date, requested):
    incoming = aum_day(tse_date, requested)
    recorded = aum_day(direct_date, requested)
    return bool(incoming and (not direct_value or not recorded or incoming >= recorded))


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS fund_tsetmc_latest (
        fund_id TEXT PRIMARY KEY REFERENCES fund_master(fund_id) ON DELETE CASCADE,
        units_date TEXT,
        nav_date TEXT,
        issued_units REAL,
        max_units REAL,
        redemption_nav REAL,
        subscription_nav REAL,
        aum_rial REAL,
        aum_date TEXT,
        avg_month_volume REAL,
        fetched_at TEXT NOT NULL,
        raw_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS fund_tsetmc_latest_aum_date_idx
        ON fund_tsetmc_latest(aum_date DESC);
      CREATE TABLE IF NOT EXISTS fund_tsetmc_whole_aum (
        reg_no TEXT NOT NULL, report_date TEXT NOT NULL,
        net_asset_rial DOUBLE PRECISION NOT NULL, fetched_at TEXT NOT NULL,
        PRIMARY KEY(reg_no, report_date)
      );
      CREATE TABLE IF NOT EXISTS fund_tsetmc_daily (
        fund_id TEXT NOT NULL REFERENCES fund_master(fund_id) ON DELETE CASCADE,
        observation_date TEXT NOT NULL,
        market_price REAL,
        closing_price REAL,
        yesterday_price REAL,
        trade_count REAL,
        trade_volume REAL,
        trade_value_rial REAL,
        fetched_at TEXT NOT NULL,
        PRIMARY KEY(fund_id, observation_date)
      );
      CREATE INDEX IF NOT EXISTS fund_tsetmc_daily_date_idx
        ON fund_tsetmc_daily(observation_date DESC, fund_id);
    ''')
    columns = {row['name'] for row in db.execute('PRAGMA table_info(fund_tsetmc_latest)').fetchall()}
    if 'aum_source' not in columns:
        db.execute('ALTER TABLE fund_tsetmc_latest ADD COLUMN aum_source TEXT')


def save_fund_observation(db, fund_id, instrument, etf, daily_rows, fetched_at=None):
    from fund_unit_adjustments import adjustment_factor
    ensure_schema(db)
    fetched_at = fetched_at or datetime.now(timezone.utc).isoformat()
    instrument = instrument or {}
    etf = etf or {}
    units = positive(instrument.get('etfIssuedUnit'))
    max_units = positive(instrument.get('zTitad'))
    redemption_nav = positive(etf.get('pRedTran'))
    subscription_nav = positive(etf.get('pSubTran'))
    units_date = tse_day(instrument.get('etfUnitDeven'))
    nav_date = tse_day(etf.get('deven') or etf.get('dEven'))
    latest_market_row = max(
        (
            row for row in (daily_rows or [])
            if tse_day(row.get('dEven')) and positive(row.get('pDrCotVal') or row.get('pClosing'))
        ),
        key=lambda row: str(row.get('dEven')),
        default=None,
    )
    # AUM is outstanding units × redemption NAV. Market price produces market
    # capitalization, not AUM, and must never be presented as net assets.
    aum_basis = redemption_nav
    aum_source = 'tsetmc-calculated' if redemption_nav else None
    aum_units = units
    if units and units_date and nav_date:
        # Source endpoints can straddle the event: compare units and NAV on
        # the same denomination without rewriting either original observation.
        if units_date < nav_date:
            aum_units *= adjustment_factor(fund_id, units_date, nav_date)
        elif nav_date < units_date:
            aum_units /= adjustment_factor(fund_id, nav_date, units_date)
    aum = aum_units * aum_basis if aum_units and aum_basis else None
    basis_date = nav_date
    aum_date = min(units_date, basis_date) if units_date and basis_date and aum else None
    raw = {'instrument': instrument, 'etf': etf}

    db.execute('''
      INSERT INTO fund_tsetmc_latest(
        fund_id, units_date, nav_date, issued_units, max_units,
        redemption_nav, subscription_nav, aum_rial, aum_date,
        avg_month_volume, fetched_at, raw_json, aum_source
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(fund_id) DO UPDATE SET
        units_date=COALESCE(excluded.units_date, fund_tsetmc_latest.units_date),
        nav_date=COALESCE(excluded.nav_date, fund_tsetmc_latest.nav_date),
        issued_units=COALESCE(excluded.issued_units, fund_tsetmc_latest.issued_units),
        max_units=COALESCE(excluded.max_units, fund_tsetmc_latest.max_units),
        redemption_nav=COALESCE(excluded.redemption_nav, fund_tsetmc_latest.redemption_nav),
        subscription_nav=COALESCE(excluded.subscription_nav, fund_tsetmc_latest.subscription_nav),
        aum_rial=COALESCE(excluded.aum_rial, fund_tsetmc_latest.aum_rial),
        aum_date=COALESCE(excluded.aum_date, fund_tsetmc_latest.aum_date),
        avg_month_volume=COALESCE(excluded.avg_month_volume, fund_tsetmc_latest.avg_month_volume),
        fetched_at=excluded.fetched_at,
        raw_json=excluded.raw_json
        ,aum_source=COALESCE(excluded.aum_source, fund_tsetmc_latest.aum_source)
    ''', (
        fund_id, units_date, nav_date, units, max_units, redemption_nav,
        subscription_nav, aum, aum_date,
        positive(instrument.get('qTotTran5JAvg')), fetched_at,
        json.dumps(raw, ensure_ascii=False, separators=(',', ':')),
        aum_source,
    ))

    for row in daily_rows or []:
        observation_date = tse_day(row.get('dEven'))
        if not observation_date:
            continue
        market_price = positive(row.get('pDrCotVal'))
        closing_price = positive(row.get('pClosing'))
        if not market_price and not closing_price:
            continue
        db.execute('''
          INSERT INTO fund_tsetmc_daily(
            fund_id, observation_date, market_price, closing_price,
            yesterday_price, trade_count, trade_volume, trade_value_rial,
            fetched_at
          ) VALUES(?,?,?,?,?,?,?,?,?)
          ON CONFLICT(fund_id, observation_date) DO UPDATE SET
            market_price=COALESCE(excluded.market_price, fund_tsetmc_daily.market_price),
            closing_price=COALESCE(excluded.closing_price, fund_tsetmc_daily.closing_price),
            yesterday_price=COALESCE(excluded.yesterday_price, fund_tsetmc_daily.yesterday_price),
            trade_count=COALESCE(excluded.trade_count, fund_tsetmc_daily.trade_count),
            trade_volume=COALESCE(excluded.trade_volume, fund_tsetmc_daily.trade_volume),
            trade_value_rial=COALESCE(excluded.trade_value_rial, fund_tsetmc_daily.trade_value_rial),
            fetched_at=excluded.fetched_at
        ''', (
            fund_id, observation_date, market_price, closing_price,
            positive(row.get('priceYesterday')), positive(row.get('zTotTran')),
            positive(row.get('qTotTran5J')), positive(row.get('qTotCap')),
            fetched_at,
        ))


def observations_for_date(db, requested):
    ensure_schema(db)
    requested_day = requested.isoformat() if isinstance(requested, date) else str(requested)[:10]
    rows = db.execute('''
      SELECT d.* FROM fund_tsetmc_daily d
      JOIN (
        SELECT fund_id, MAX(observation_date) AS observation_date
        FROM fund_tsetmc_daily
        WHERE observation_date <= ?
        GROUP BY fund_id
      ) picked ON picked.fund_id=d.fund_id AND picked.observation_date=d.observation_date
    ''', (requested_day,)).fetchall()
    daily = {row['fund_id']: dict(row) for row in rows}
    # Raw TSETMC prices can jump by a large factor after a unit split/capital
    # action. TSETMC publishes an adjusted `yesterday_price` for that day, so a
    # cumulative chain of official daily returns remains comparable across the
    # event while end/start raw prices do not.
    adjusted_indexes = adjusted_return_indexes(db, requested_day)
    for fund_id, index_value in adjusted_indexes.items():
        if fund_id in daily:
            daily[fund_id]['adjusted_return_index'] = index_value
    latest = {
        row['fund_id']: dict(row)
        for row in db.execute('''
          SELECT * FROM fund_tsetmc_latest
          WHERE (aum_date IS NULL OR aum_date <= ?)
            AND (nav_date IS NULL OR nav_date <= ?)
            AND (units_date IS NULL OR units_date <= ?)
        ''', (requested_day, requested_day, requested_day)).fetchall()
    }
    whole_rows = db.execute('''
      SELECT f.fund_id, a.report_date, a.net_asset_rial
      FROM fund_tsetmc_whole_aum a
      JOIN (SELECT reg_no,MAX(report_date) AS report_date FROM fund_tsetmc_whole_aum
            WHERE report_date <= ? GROUP BY reg_no) picked
        ON picked.reg_no=a.reg_no AND picked.report_date=a.report_date
      JOIN fund_master f ON f.reg_no=a.reg_no AND f.fund_type=22 AND f.status='active'
    ''', (requested_day,)).fetchall()
    for row in whole_rows:
        latest.setdefault(row['fund_id'], {}).update({
            'whole_aum_rial': row['net_asset_rial'],
            'whole_aum_date': row['report_date'],
        })
    return daily, latest


def adjusted_return_indexes(db, requested_day):
    if getattr(db, 'is_postgres', False):
        # Return one aggregate per fund instead of transferring/allocating the
        # entire price history on every live API read. Same split guard and
        # same cumulative product, expressed as exp(sum(ln(daily ratio))).
        rows = db.execute('''
          SELECT fund_id,
                 EXP(SUM(LN(CAST(closing_price AS DOUBLE PRECISION)
                            / CAST(yesterday_price AS DOUBLE PRECISION)))) AS return_index
          FROM fund_tsetmc_daily
          WHERE observation_date <= ?
            AND closing_price > 0 AND yesterday_price > 0
            AND CAST(closing_price AS DOUBLE PRECISION)
                / CAST(yesterday_price AS DOUBLE PRECISION) BETWEEN 0.5 AND 1.5
          GROUP BY fund_id
        ''', (requested_day,)).fetchall()
        return {row['fund_id']: float(row['return_index']) for row in rows}
    # Keep SQLite development compatible even without optional math functions.
    indexes = {}
    for row in db.execute('''
      SELECT fund_id, closing_price, yesterday_price
      FROM fund_tsetmc_daily
      WHERE observation_date <= ?
        AND closing_price > 0 AND yesterday_price > 0
      ORDER BY fund_id, observation_date
    ''', (requested_day,)).fetchall():
        ratio = float(row['closing_price']) / float(row['yesterday_price'])
        if 0.5 <= ratio <= 1.5:
            fund_id = row['fund_id']
            indexes[fund_id] = indexes.get(fund_id, 1.0) * ratio
    return indexes


def overlay_tsetmc(items_by_id, daily, latest, requested):
    """Apply TSETMC field-by-field; leave Fipiran only as a missing-field fallback."""
    requested_day = requested.isoformat() if isinstance(requested, date) else str(requested)[:10]
    for fund_id, item in items_by_id.items():
        item = dict(item)
        tse_latest = latest.get(fund_id) or {}
        tse_daily = daily.get(fund_id) or {}

        units = positive(tse_latest.get('issued_units'))
        max_units = positive(tse_latest.get('max_units'))
        nav = positive(tse_latest.get('redemption_nav'))
        issue_nav = positive(tse_latest.get('subscription_nav'))
        aum = positive(tse_latest.get('aum_rial')) if tse_latest.get('aum_source') != 'tsetmc-market-calculated' else None
        fallback_aum = positive(item.get('fundSize') or item.get('netAsset'))
        fund_type = int(item.get('fundType') or 0)
        is_leveraged = fund_type == 22
        if fund_type == 4:
            fallback_aum = positive(item.get('fundSize')) or positive(item.get('netAsset'))
            if not prefer_tsetmc_aum(fallback_aum, item.get('_rasadAumDate'),
                                      tse_latest.get('aum_date'), requested_day):
                aum = None
        # Preserve the coherent source pair before replacing individual fields.
        # An already-overlaid TSETMC count must not be relabeled as Fipiran.
        fipiran_units = positive(item.get('investedUnits'))
        if fipiran_units and not str(item.get('_rasadUnitsSource') or '').startswith('tsetmc'):
            item['_rasadFlowUnits'] = fipiran_units
            item['_rasadFlowUnitsSource'] = item.get('_rasadUnitsSource') or 'fipiran'
            item['_rasadFlowUnitsDate'] = str(item.get('_rasadUnitsDate') or item.get('date') or item.get('_rasadDataDate') or '')[:10] or None
            item['_rasadFlowNav'] = positive(item.get('cancelNav') or item.get('statisticalNav') or item.get('issueNav'))
        if units:
            # Keep Fipiran units for range cash-flow calculations. Comparing a
            # historical Fipiran unit count with a current TSETMC share count
            # is invalid, especially for leveraged multi-class funds.
            item['investedUnits'] = units
            item['_rasadUnitsSource'] = 'tsetmc'
            item['_rasadUnitsDate'] = tse_latest.get('units_date')
        if units and max_units and units <= max_units:
            item['_rasadIssuedUnits'] = units
            item['_rasadMaxUnits'] = max_units
            item['_rasadRemainingUnits'] = max_units - units
            item['_rasadCapacityDataDate'] = tse_latest.get('units_date')
            item['_rasadCapacityValid'] = True
            item['_rasadFundAtCapacity'] = units == max_units
        if nav:
            item['cancelNav'] = nav
            item['_rasadNavSource'] = 'tsetmc'
            item['_rasadNavDate'] = tse_latest.get('nav_date')
        elif positive(item.get('cancelNav') or item.get('statisticalNav')):
            item['_rasadNavSource'] = 'fipiran-fallback'
        if issue_nav:
            item['issueNav'] = issue_nav
        # A leveraged fund has ordinary and premium unit classes. TSETMC's
        # instrument-level units cover only the traded premium class, so
        # units * NAV is not the total fund AUM. Keep Fipiran's whole-fund AUM.
        whole_aum = positive(tse_latest.get('whole_aum_rial'))
        whole_date = aum_day(tse_latest.get('whole_aum_date'), requested_day)
        if is_leveraged and whole_aum and whole_date:
            item['fundSize'] = item['netAsset'] = whole_aum
            item['_rasadAumSource'] = 'tsetmc-fund-catalog'
            item['_rasadAumDate'] = whole_date
        elif is_leveraged and fallback_aum:
            item['fundSize'] = fallback_aum
            item['netAsset'] = fallback_aum
            item['_rasadAumSource'] = 'fipiran-total-leveraged'
            item['_rasadAumDate'] = aum_day(item.get('_rasadAumDate') or item.get('date'), requested_day)
        elif aum and not is_leveraged:
            item['fundSize'] = aum
            item['netAsset'] = aum
            item['_rasadAumSource'] = tse_latest.get('aum_source') or 'tsetmc-calculated'
            item['_rasadAumDate'] = tse_latest.get('aum_date')
        elif fallback_aum:
            if fund_type == 4:
                item.setdefault('_rasadAumSource', 'fipiran-fallback')
            else:
                item['_rasadAumSource'] = 'fipiran-fallback'

        market_price = positive(tse_daily.get('market_price') or tse_daily.get('closing_price'))
        adjusted_return_index = positive(tse_daily.get('adjusted_return_index'))
        if adjusted_return_index or market_price:
            item['_rasadReturnValue'] = adjusted_return_index or market_price
            item['_rasadReturnSource'] = 'tsetmc-market'
            item['_rasadReturnBasis'] = 'adjusted-index' if adjusted_return_index else 'raw-price'
            item['_rasadReturnDate'] = tse_daily.get('observation_date')
        elif positive(item.get('cancelNav') or item.get('statisticalNav') or item.get('issueNav')):
            item['_rasadReturnValue'] = positive(item.get('cancelNav') or item.get('statisticalNav') or item.get('issueNav'))
            item['_rasadReturnSource'] = 'fipiran-nav-fallback'
            item['_rasadReturnBasis'] = 'raw-nav'
            item['_rasadReturnDate'] = item.get('_rasadDataDate')

        dates = [value for value in (
            item.get('_rasadAumDate'), item.get('_rasadNavDate'),
            item.get('_rasadReturnDate'), item.get('_rasadDataDate'),
        ) if value]
        item['_rasadDataDate'] = max(dates) if dates else None
        item['_rasadRequestedDate'] = requested_day
        items_by_id[fund_id] = item
    return items_by_id


def health(db):
    ensure_schema(db)
    latest = dict(db.execute('''
      SELECT COUNT(*) AS funds,
             SUM(CASE WHEN aum_rial > 0 THEN 1 ELSE 0 END) AS with_aum,
             SUM(CASE WHEN redemption_nav > 0 THEN 1 ELSE 0 END) AS with_nav,
             SUM(CASE WHEN issued_units > 0 THEN 1 ELSE 0 END) AS with_units,
             MAX(fetched_at) AS last_fetch
      FROM fund_tsetmc_latest
    ''').fetchone())
    latest['dailyRows'] = db.execute('SELECT COUNT(*) AS count FROM fund_tsetmc_daily').fetchone()['count']
    latest['latestMarketDate'] = db.execute('SELECT MAX(observation_date) AS day FROM fund_tsetmc_daily').fetchone()['day']
    return latest
