#!/usr/bin/env python3
"""Permanent fund identity catalog.

Dynamic observations (NAV, AUM, prices and holdings) never own identity. They
are attached to a stable fund_id through source keys. New identities are added;
missing observations never delete or rename an existing fund.
"""

import json
import re
from datetime import date, datetime, timezone
from pathlib import Path


SEED_PATH = Path(__file__).with_name('fund_master_seed.json')
IDENTITY_FIELDS = {
    'name': 'canonical_name',
    'smallSymbolName': 'symbol',
    'fundType': 'fund_type',
    'typeOfInvest': 'trade_method',
    'manager': 'manager',
    'regNo': 'reg_no',
    'insCode': 'ins_code',
    'initiationDate': 'initiation_date',
    'websiteAddress': 'website_json',
}
LOCKABLE_COLUMNS = tuple(IDENTITY_FIELDS.values())
SECONDARY_MARKET_GROUPS = {'52', '54', 'H2', 'H4', '2A', '4A', 'T2', 'T4', 'QT'}


def normalize_text(value):
    return re.sub(
        r'\s+',
        ' ',
        str(value or '').replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک').replace('\u200c', ' '),
    ).strip()


# The four separately traded classes share one regulatory registration.
# Source labels confirmed against TSETMC instrument identities; only recognized names.
_SHARED_AGAH_CLASSES = {
 'صندوقسرمایهگذاریصنایعآگاه3-بخشی': ('آلیاژ', '52497713622747990'),
 'صندوقسرمایهگذاریصنایعآگاه4-بخشی': ('بانکا', '37120336886630649'),
 'صندوقسرمایهگذاریصنایعآگاه2-بخشی': ('اتوآگاه', '6328167131743522'),
 'صندوقسرمایهگذاریصنایعآگاه1-بخشی': ('پتروآگاه', '37828981835497620'),
 'بخشیصنایعآگاه': ('پتروآگاه', '37828981835497620'),
 'صندوقسرمایهگذاریبخشیآلیاژ': ('آلیاژ', '52497713622747990'),
 'صندوقسرمایهگذاریبخشیاتوآگاه': ('اتوآگاه', '6328167131743522'),
 'صندوقسرمایهگذاریبخشیبانکا': ('بانکا', '37120336886630649'),
 'صندوقسرمایهگذاریبخشیپتروآگاه': ('پتروآگاه', '37828981835497620'),
 'آلیاژ': ('آلیاژ', '52497713622747990'),
 'اتوآگاه': ('اتوآگاه', '6328167131743522'),
 'بانکا': ('بانکا', '37120336886630649'),
 'پتروآگاه': ('پتروآگاه', '37828981835497620'),
}
# Independently checked against dated official closing prices and issuer class
# identities. Affected raw records are retained but not treated as valid observations.
_SHARED_AGAH_BAD_NAV = {
 '52497713622747990': {
  ('2026-11-15',19238),('2026-11-17',19677),('2026-11-20',19899),
  ('2026-11-21',20186),('2026-11-22',20620),('2026-11-23',20816),('2026-11-24',21269)
 },
 '6328167131743522': {
  ('2026-11-16',45615),('2026-11-16',45607),('2026-11-17',45487),
  ('2026-11-20',45175),('2026-11-21',44724),('2026-11-22',45376),
  ('2026-11-23',46080),('2026-11-24',47145)
 }
}
def reconcile_shared_class(item):
    if str(item.get('regNo') or '').strip() != '12093':
        return item
    label=normalize_text(item.get('name')).replace(' ', '').replace('\u200c','')
    match=_SHARED_AGAH_CLASSES.get(label)
    if not match:
        return item
    symbol, code=match
    result=item
    if str(item.get('insCode') or '') != code or item.get('smallSymbolName') != symbol:
        result=dict(item, insCode=code, smallSymbolName=symbol)
        if 'symbol' in result:
            result['symbol']=symbol
        if result.get('aliases'):
            result['aliases']=[a for a in result['aliases'] if not str(a).startswith(('tsetmc:', 'fipiran:'))]
    try:
        bad=(str(item.get('date') or '')[:10],float(item.get('cancelNav'))) in _SHARED_AGAH_BAD_NAV.get(code,set())
    except (TypeError,ValueError):
        bad=False
    if bad:
        result=dict(result, _rasadSourceQuarantine=True)
        # All dynamic fields in a wrong class record are unreliable. Never synthesize zero.
        for key in ('cancelNav','statisticalNav','issueNav','fundSize','netAsset','investedUnits','dailyEfficiency','weeklyEfficiency','monthlyEfficiency','quarterlyEfficiency','sixMonthEfficiency','annualEfficiency'):
            result.pop(key,None)
    return result

def has_value(value):
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return True


def normalize_day(value):
    raw = str(value or '').strip()[:10]
    try:
        return date.fromisoformat(raw).isoformat()
    except ValueError:
        return None


def source_keys(item):
    ins_code = str(item.get('insCode') or '').strip()
    reg_no = str(item.get('regNo') or '').strip()
    symbol = normalize_text(item.get('smallSymbolName') or item.get('symbol'))
    trade_method = str(item.get('typeOfInvest') or '').strip()
    keys = []
    if ins_code:
        keys.append(('tsetmc', ins_code))
    if reg_no and symbol and trade_method == 'Negotiable':
        keys.append(('fipiran', f'reg-symbol:{reg_no}:{symbol}'))
    elif reg_no:
        keys.append(('fipiran', f'reg:{reg_no}'))
    for alias in item.get('aliases') or []:
        source, _, key = str(alias).partition(':')
        if source and key:
            keys.append((source, key))
    return list(dict.fromkeys(keys))


def preferred_fund_id(item):
    ins_code = str(item.get('insCode') or '').strip()
    if ins_code:
        return f'ins:{ins_code}'
    reg_no = str(item.get('regNo') or '').strip()
    symbol = normalize_text(item.get('smallSymbolName') or item.get('symbol'))
    if reg_no and symbol and item.get('typeOfInvest') == 'Negotiable':
        return f'reg-symbol:{reg_no}:{symbol}'
    if reg_no:
        return f'reg:{reg_no}'
    name = normalize_text(item.get('name'))
    manager = normalize_text(item.get('manager'))
    return f'name:{name}:{manager}' if name else ''


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS fund_master (
        fund_id TEXT PRIMARY KEY,
        canonical_name TEXT NOT NULL,
        symbol TEXT,
        fund_type INTEGER,
        trade_method TEXT,
        manager TEXT,
        reg_no TEXT,
        ins_code TEXT,
        initiation_date TEXT,
        website_json TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        identity_source TEXT NOT NULL,
        locked_fields_json TEXT NOT NULL DEFAULT '[]',
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS fund_master_ins_code_uq
        ON fund_master(ins_code) WHERE ins_code IS NOT NULL AND ins_code != '';
      CREATE INDEX IF NOT EXISTS fund_master_type_idx ON fund_master(fund_type, status);
      CREATE INDEX IF NOT EXISTS fund_master_last_seen_idx ON fund_master(last_seen DESC);
      CREATE TABLE IF NOT EXISTS fund_source_identity (
        source TEXT NOT NULL,
        source_key TEXT NOT NULL,
        fund_id TEXT NOT NULL REFERENCES fund_master(fund_id) ON DELETE CASCADE,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        PRIMARY KEY(source, source_key)
      );
      CREATE INDEX IF NOT EXISTS fund_source_identity_fund_idx ON fund_source_identity(fund_id);
      CREATE TABLE IF NOT EXISTS fund_market_instrument (
        source TEXT NOT NULL,
        source_key TEXT NOT NULL,
        fund_id TEXT NOT NULL REFERENCES fund_master(fund_id) ON DELETE CASCADE,
        symbol TEXT NOT NULL,
        display_name TEXT,
        flow TEXT,
        market_group TEXT,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        PRIMARY KEY(source, source_key)
      );
      CREATE INDEX IF NOT EXISTS fund_market_instrument_fund_idx
        ON fund_market_instrument(fund_id);
      CREATE TABLE IF NOT EXISTS fund_identity_change_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fund_id TEXT NOT NULL,
        field_name TEXT NOT NULL,
        old_value TEXT,
        proposed_value TEXT,
        source TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        UNIQUE(fund_id, field_name, proposed_value, source)
      );
      CREATE TABLE IF NOT EXISTS fund_master_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    ''')


def _db_value(column, value):
    if column == 'fund_type':
        try:
            return int(value)
        except (TypeError, ValueError):
            return None
    if column == 'website_json':
        return json.dumps(value, ensure_ascii=False, separators=(',', ':')) if has_value(value) else None
    if column == 'initiation_date':
        return str(value or '').strip() or None
    if column in ('canonical_name', 'symbol', 'manager'):
        return normalize_text(value) or None
    return str(value).strip() if has_value(value) else None


def metadata_from_item(item):
    out = {}
    for source_field, column in IDENTITY_FIELDS.items():
        value = item.get(source_field)
        if source_field == 'smallSymbolName' and not has_value(value):
            value = item.get('symbol')
        converted = _db_value(column, value)
        if has_value(converted):
            out[column] = converted
    return out


def resolve_fund_id(db, item):
    for source, key in source_keys(item):
        row = db.execute(
            'SELECT fund_id FROM fund_source_identity WHERE source=? AND source_key=?',
            (source, key),
        ).fetchone()
        if row:
            return row['fund_id']
    ins_code = str(item.get('insCode') or '').strip()
    if ins_code:
        row = db.execute('SELECT fund_id FROM fund_master WHERE ins_code=?', (ins_code,)).fetchone()
        if row:
            return row['fund_id']
    return None


def _record_change(db, fund_id, column, old_value, proposed_value, source, observed_at):
    db.execute('''
      INSERT OR IGNORE INTO fund_identity_change_log(
        fund_id, field_name, old_value, proposed_value, source, observed_at
      ) VALUES(?,?,?,?,?,?)
    ''', (
        fund_id,
        column,
        None if old_value is None else str(old_value),
        None if proposed_value is None else str(proposed_value),
        source,
        observed_at,
    ))


def upsert_fund(db, item, observed_day, source='fipiran', authoritative=False, observed_at=None):
    ensure_schema(db)
    observed_at = observed_at or datetime.now(timezone.utc).isoformat()
    observed_day = normalize_day(observed_day) or observed_at[:10]
    metadata = metadata_from_item(item)
    fund_id = resolve_fund_id(db, item)
    row = db.execute('SELECT * FROM fund_master WHERE fund_id=?', (fund_id,)).fetchone() if fund_id else None

    if row is None:
        fund_id = preferred_fund_id(item)
        if not fund_id or not metadata.get('canonical_name'):
            return None
        locked = sorted(metadata) if authoritative else []
        db.execute('''
          INSERT INTO fund_master(
            fund_id, canonical_name, symbol, fund_type, trade_method, manager,
            reg_no, ins_code, initiation_date, website_json, status,
            identity_source, locked_fields_json, first_seen, last_seen,
            created_at, updated_at
          ) VALUES(?,?,?,?,?,?,?,?,?,?,'active',?,?,?,?,?,?)
        ''', (
            fund_id,
            metadata['canonical_name'], metadata.get('symbol'), metadata.get('fund_type'),
            metadata.get('trade_method'), metadata.get('manager'), metadata.get('reg_no'),
            metadata.get('ins_code'), metadata.get('initiation_date'), metadata.get('website_json'),
            source, json.dumps(locked, separators=(',', ':')), observed_day, observed_day,
            observed_at, observed_at,
        ))
    else:
        current = dict(row)
        locked = set(json.loads(current.get('locked_fields_json') or '[]'))
        updates = {}
        for column, proposed in metadata.items():
            existing = current.get(column)
            if not has_value(existing):
                updates[column] = proposed
            elif authoritative and str(existing) != str(proposed):
                updates[column] = proposed
                locked.add(column)
            elif str(existing) != str(proposed):
                _record_change(db, fund_id, column, existing, proposed, source, observed_at)
        if authoritative:
            locked.update(metadata)
        updates.update({
            'last_seen': max(current['last_seen'], observed_day),
            'updated_at': observed_at,
            'locked_fields_json': json.dumps(sorted(locked), separators=(',', ':')),
        })
        assignments = ','.join(f'{column}=?' for column in updates)
        db.execute(
            f'UPDATE fund_master SET {assignments} WHERE fund_id=?',
            (*updates.values(), fund_id),
        )

    for key_source, key in source_keys(item):
        db.execute('''
          INSERT INTO fund_source_identity(source, source_key, fund_id, first_seen, last_seen)
          VALUES(?,?,?,?,?)
          ON CONFLICT(source, source_key) DO UPDATE SET
            fund_id=excluded.fund_id,
            last_seen=MAX(fund_source_identity.last_seen, excluded.last_seen)
        ''', (key_source, key, fund_id, observed_day, observed_day))
    return fund_id


def sync_items(db, items, observed_day, source='fipiran', authoritative=False, observed_at=None):
    fund_ids = []
    for item in items:
        fund_id = upsert_fund(db, item, observed_day, source, authoritative, observed_at)
        if fund_id:
            fund_ids.append(fund_id)
    return fund_ids


def _load_seed():
    try:
        return json.loads(SEED_PATH.read_text(encoding='utf-8'))
    except (FileNotFoundError, json.JSONDecodeError):
        return {'version': 'missing', 'funds': []}


def bootstrap(db):
    ensure_schema(db)
    migration = db.execute(
        "SELECT setting_value FROM fund_master_settings WHERE setting_key='legacy_registry_migration'"
    ).fetchone()
    if not migration or migration['setting_value'] != 'v1':
        registry_rows = db.execute(
            'SELECT metadata_json, first_seen, last_seen, updated_at FROM fipiran_fund_registry ORDER BY updated_at ASC'
        ).fetchall()
        for row in registry_rows:
            item = json.loads(row['metadata_json'])
            upsert_fund(db, item, row['first_seen'], 'fipiran-migration', False, row['updated_at'])
            fund_id = resolve_fund_id(db, item)
            if fund_id:
                db.execute(
                    'UPDATE fund_master SET last_seen=MAX(last_seen, ?) WHERE fund_id=?',
                    (row['last_seen'], fund_id),
                )
        now = datetime.now(timezone.utc).isoformat()
        db.execute('''
          INSERT INTO fund_master_settings(setting_key, setting_value, updated_at)
          VALUES('legacy_registry_migration','v1',?)
          ON CONFLICT(setting_key) DO UPDATE SET
            setting_value=excluded.setting_value, updated_at=excluded.updated_at
        ''', (now,))

    seed = _load_seed()
    current_version = db.execute(
        "SELECT setting_value FROM fund_master_settings WHERE setting_key='seed_version'"
    ).fetchone()
    if not current_version or current_version['setting_value'] != seed['version']:
        today = datetime.now(timezone.utc).date().isoformat()
        sync_items(db, seed.get('funds') or [], today, 'manual+tsetmc', True)
        now = datetime.now(timezone.utc).isoformat()
        db.execute('''
          INSERT INTO fund_master_settings(setting_key, setting_value, updated_at)
          VALUES('seed_version',?,?)
          ON CONFLICT(setting_key) DO UPDATE SET
            setting_value=excluded.setting_value, updated_at=excluded.updated_at
        ''', (seed['version'], now))

    # Fipiran sometimes publishes an identity-less ETF row (regNo only) beside
    # the real market instrument (same regNo + symbol + insCode). Preserve that
    # row for audit/source resolution, but never expose it as another fund.
    identity_alias_cursor = db.execute('''
      UPDATE fund_master AS alias
      SET status='alias'
      WHERE alias.status='active'
        AND COALESCE(alias.ins_code, '')=''
        AND COALESCE(alias.symbol, '')=''
        AND COALESCE(alias.reg_no, '')!=''
        AND EXISTS (
          SELECT 1 FROM fund_master AS instrument
          WHERE instrument.fund_id != alias.fund_id
            AND instrument.reg_no=alias.reg_no
            AND COALESCE(instrument.ins_code, '')!=''
            AND COALESCE(instrument.symbol, '')!=''
        )
    ''')
    identity_aliases_hidden = max(0, identity_alias_cursor.rowcount or 0)

    # Relink source observations owned by an old identity-less copy. Merely
    # hiding the catalog row is insufficient: the snapshot merger resolves by
    # source key and would otherwise recreate the duplicate in API responses.
    identity_less_rows = db.execute('''
      SELECT fund_id, reg_no FROM fund_master
      WHERE status IN ('active','alias')
        AND COALESCE(ins_code, '')=''
        AND COALESCE(symbol, '')=''
        AND COALESCE(reg_no, '')!=''
    ''').fetchall()
    for alias in identity_less_rows:
        candidates = db.execute('''
          SELECT fund_id FROM fund_master
          WHERE status='active' AND fund_id!=? AND reg_no=?
            AND COALESCE(ins_code, '')!='' AND COALESCE(symbol, '')!=''
          ORDER BY fund_id
        ''', (alias['fund_id'], alias['reg_no'])).fetchall()
        if len(candidates) != 1:
            continue
        canonical_id = candidates[0]['fund_id']
        moved = db.execute(
            'UPDATE fund_source_identity SET fund_id=? WHERE fund_id=?',
            (canonical_id, alias['fund_id']),
        ).rowcount or 0
        db.execute("UPDATE fund_master SET status='alias' WHERE fund_id=?", (alias['fund_id'],))
        identity_aliases_hidden += max(0, moved)

    # A secondary TSETMC board (for example جواهر2 in group QT) is another
    # order book for the same fund. Older discovery versions did not recognise
    # QT and therefore created a second active fund with fake AUM/return data.
    # Relink those source keys/instruments to the base symbol and hide only the
    # duplicate catalog row. Historical raw observations remain available for
    # audit but can no longer leak into public fund lists.
    secondary_rows = db.execute('''
      SELECT DISTINCT f.fund_id, f.symbol, f.fund_type, f.trade_method
      FROM fund_master f
      JOIN fund_market_instrument i ON i.fund_id=f.fund_id
      WHERE f.status='active'
        AND i.market_group IN ('52','54','H2','H4','2A','4A','T2','T4','QT')
        AND COALESCE(f.symbol, '')=COALESCE(i.symbol, '')
    ''').fetchall()
    merged_secondary_aliases = 0
    for alias in secondary_rows:
        alias_symbol = normalize_text(alias['symbol'])
        base_symbol = re.sub(r'[۰-۹0-9]+$', '', alias_symbol).strip()
        if not base_symbol or base_symbol == alias_symbol:
            continue
        candidates = db.execute('''
          SELECT fund_id FROM fund_master
          WHERE status='active' AND symbol=? AND fund_id!=?
            AND (fund_type=? OR fund_type IS NULL OR ? IS NULL)
          ORDER BY fund_id
        ''', (base_symbol, alias['fund_id'], alias['fund_type'], alias['fund_type'])).fetchall()
        if len(candidates) != 1:
            continue
        canonical_id = candidates[0]['fund_id']
        db.execute(
            'UPDATE fund_source_identity SET fund_id=? WHERE fund_id=?',
            (canonical_id, alias['fund_id']),
        )
        db.execute(
            'UPDATE fund_market_instrument SET fund_id=? WHERE fund_id=?',
            (canonical_id, alias['fund_id']),
        )
        db.execute("UPDATE fund_master SET status='alias' WHERE fund_id=?", (alias['fund_id'],))
        merged_secondary_aliases += 1

    if identity_aliases_hidden or merged_secondary_aliases:
        # Materialized comparisons embed the catalog. Force regeneration so a
        # repaired identity becomes visible immediately on every fund page.
        try:
            db.execute('DELETE FROM fipiran_compare_cache')
        except Exception:
            # Minimal/test catalogs may not include the snapshot cache table.
            pass

    # These Fipiran rows are legacy identity-less copies of the corresponding
    # TSETMC instruments. Keep their source keys for auditability, but attach
    # them to the canonical fund and never expose them as separate funds.
    known_aliases = {
        'reg:12570': '21731820344041381',  # صنایع کارآمد -> اتوکار
        'reg:12571': '4142914008323611',   # صنایع پیشرفت صبا -> تراست
    }
    for alias_id, canonical_ins_code in known_aliases.items():
        canonical = db.execute(
            "SELECT fund_id FROM fund_master WHERE ins_code=? AND status='active'",
            (canonical_ins_code,),
        ).fetchone()
        alias = db.execute('SELECT fund_id FROM fund_master WHERE fund_id=?', (alias_id,)).fetchone()
        if not canonical or not alias:
            continue
        db.execute(
            'UPDATE fund_source_identity SET fund_id=? WHERE fund_id=?',
            (canonical['fund_id'], alias_id),
        )
        db.execute("UPDATE fund_master SET status='alias' WHERE fund_id=?", (alias_id,))


def read_catalog(db, requested=None):
    bootstrap(db)
    params = []
    where = "status='active'"
    if requested:
        where += ' AND (initiation_date IS NULL OR substr(initiation_date,1,10) <= ?)'
        params.append(requested.isoformat() if isinstance(requested, date) else str(requested)[:10])
    rows = db.execute(f'SELECT * FROM fund_master WHERE {where} ORDER BY fund_id', params).fetchall()
    instrument_rows = db.execute('''
      SELECT fund_id, source_key, symbol, display_name, flow, market_group
      FROM fund_market_instrument
      ORDER BY fund_id, symbol, source_key
    ''').fetchall()
    instruments_by_fund = {}
    for instrument in instrument_rows:
        instruments_by_fund.setdefault(instrument['fund_id'], []).append({
            'insCode': instrument['source_key'],
            'symbol': instrument['symbol'],
            'name': instrument['display_name'],
            'flow': instrument['flow'],
            'group': instrument['market_group'],
        })
    out = {}
    for row in rows:
        item = {
            'regNo': row['reg_no'],
            'name': row['canonical_name'],
            'smallSymbolName': row['symbol'],
            'fundType': row['fund_type'],
            'typeOfInvest': row['trade_method'],
            'initiationDate': row['initiation_date'],
            'manager': row['manager'],
            'insCode': row['ins_code'],
            'websiteAddress': json.loads(row['website_json']) if row['website_json'] else None,
            '_rasadFirstSeen': row['first_seen'],
            '_rasadLastSeen': row['last_seen'],
            '_rasadIdentitySource': row['identity_source'],
            '_rasadMarketInstruments': instruments_by_fund.get(row['fund_id'], []),
        }
        out[row['fund_id']] = {key: value for key, value in item.items() if value is not None}
    return out


def identity_map(db):
    bootstrap(db)
    rows = db.execute('SELECT source, source_key, fund_id FROM fund_source_identity').fetchall()
    return {(row['source'], row['source_key']): row['fund_id'] for row in rows}


def resolve_from_map(item, mapping):
    item = reconcile_shared_class(item)
    if item.get("_rasadSourceQuarantine"):
        return ""
    for key in source_keys(item):
        if key in mapping:
            return mapping[key]
    return preferred_fund_id(item)


def catalog_health(db):
    bootstrap(db)
    summary = dict(db.execute('''
      SELECT COUNT(*) AS total,
             COUNT(DISTINCT fund_id) AS unique_funds,
             SUM(CASE WHEN ins_code IS NOT NULL AND ins_code != '' THEN 1 ELSE 0 END) AS with_tsetmc,
             SUM(CASE WHEN reg_no IS NOT NULL AND reg_no != '' THEN 1 ELSE 0 END) AS with_fipiran,
             SUM(CASE WHEN fund_type IS NULL THEN 1 ELSE 0 END) AS missing_type,
             SUM(CASE WHEN manager IS NULL OR manager = '' THEN 1 ELSE 0 END) AS missing_manager
      FROM fund_master WHERE status='active'
    ''').fetchone())
    summary['sourceKeys'] = db.execute('SELECT COUNT(*) AS count FROM fund_source_identity').fetchone()['count']
    summary['aliases'] = db.execute("SELECT COUNT(*) AS count FROM fund_master WHERE status='alias'").fetchone()['count']
    summary['pendingIdentityChanges'] = db.execute('SELECT COUNT(*) AS count FROM fund_identity_change_log').fetchone()['count']
    summary['byType'] = {
        str(row['fund_type']): row['count']
        for row in db.execute('''
          SELECT fund_type, COUNT(*) AS count FROM fund_master
          WHERE status='active' GROUP BY fund_type ORDER BY fund_type
        ''').fetchall()
    }
    return summary
