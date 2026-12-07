#!/usr/bin/env python3
"""Recent fixed-income daily-rate averages from persisted source observations."""

import json
import math
from collections import defaultdict
from datetime import date, timedelta


def _number(value):
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _fipiran_source_key(item):
    reg_no = str(item.get('regNo') or '').strip()
    symbol = str(item.get('smallSymbolName') or item.get('symbol') or '').strip()
    if reg_no and symbol and item.get('typeOfInvest') == 'Negotiable':
        return f'reg-symbol:{reg_no}:{symbol}'
    return f'reg:{reg_no}' if reg_no else None


def _is_iran_workday(day):
    # Python: Monday=0 ... Sunday=6. Iran's weekend is Thursday/Friday.
    return day.weekday() not in (3, 4)


def _average_payload(rows, working_days, source):
    ordered = sorted(rows, key=lambda row: row[0])[-working_days:]
    if len(ordered) < working_days:
        return None
    values = [row[1] for row in ordered]
    average = sum(values) / len(values)
    # A fully flat fallback series is commonly a missing/stale source signal;
    # do not turn that into a misleading numeric zero.
    if not math.isfinite(average) or all(abs(value) < 1e-12 for value in values):
        return None
    return {
        'averageDailyRate': round(average, 6),
        'observationCount': len(values),
        'startDate': ordered[0][0],
        'endDate': ordered[-1][0],
        'source': source,
    }


def calculate_fixed_income_daily_rates(db, requested_day, working_days=5, lookback_days=21):
    requested = date.fromisoformat(str(requested_day))
    if working_days != 5:
        raise ValueError('workingDays must be 5')
    start_day = (requested - timedelta(days=lookback_days)).isoformat()

    fixed_rows = db.execute('''
      SELECT fund_id FROM fund_master
      WHERE fund_type=4 AND status='active'
    ''').fetchall()
    fixed_ids = {row['fund_id'] for row in fixed_rows}
    if not fixed_ids:
        return {'requestedDate': requested.isoformat(), 'workingDays': working_days, 'rates': {}}

    placeholders = ','.join('?' for _ in fixed_ids)
    tsetmc_points = defaultdict(list)
    market_rows = db.execute(f'''
      SELECT fund_id, observation_date, market_price, closing_price, yesterday_price
      FROM fund_tsetmc_daily
      WHERE fund_id IN ({placeholders})
        AND observation_date BETWEEN ? AND ?
      ORDER BY observation_date
    ''', (*sorted(fixed_ids), start_day, requested.isoformat())).fetchall()
    for row in market_rows:
        price = _number(row['market_price']) or _number(row['closing_price'])
        yesterday = _number(row['yesterday_price'])
        if price and yesterday and price > 0 and yesterday > 0:
            tsetmc_points[row['fund_id']].append((
                row['observation_date'],
                (price / yesterday - 1) * 100,
            ))

    source_rows = db.execute('''
      SELECT source_key, fund_id FROM fund_source_identity WHERE source='fipiran'
    ''').fetchall()
    fund_by_source = {row['source_key']: row['fund_id'] for row in source_rows}
    fipiran_points = defaultdict(list)
    snapshot_rows = db.execute('''
      SELECT snapshot_date, items_json FROM fipiran_snapshots
      WHERE snapshot_date BETWEEN ? AND ?
      ORDER BY snapshot_date
    ''', (start_day, requested.isoformat())).fetchall()
    for snapshot in snapshot_rows:
        snapshot_day = date.fromisoformat(snapshot['snapshot_date'])
        if not _is_iran_workday(snapshot_day):
            continue
        for item in json.loads(snapshot['items_json']):
            fund_id = fund_by_source.get(_fipiran_source_key(item))
            if fund_id not in fixed_ids:
                continue
            daily_rate = _number(item.get('dailyEfficiency'))
            if daily_rate is None or not -100 < daily_rate < 100:
                continue
            fipiran_points[fund_id].append((snapshot['snapshot_date'], daily_rate))

    rates = {}
    for fund_id in fixed_ids:
        result = _average_payload(tsetmc_points.get(fund_id, []), working_days, 'tsetmc-market')
        if result is None:
            result = _average_payload(fipiran_points.get(fund_id, []), working_days, 'fipiran-daily-efficiency')
        if result is not None:
            rates[fund_id] = result

    return {
        'requestedDate': requested.isoformat(),
        'workingDays': working_days,
        'labelWindowDays': 7,
        'rates': rates,
    }


def calculate_fixed_income_market_returns(db, requested_day):
    requested = date.fromisoformat(requested_day)
    history = defaultdict(list)
    rows = db.execute('''
      SELECT d.fund_id, d.observation_date, d.closing_price, d.yesterday_price
      FROM fund_tsetmc_daily d JOIN fund_master f ON f.fund_id=d.fund_id
      WHERE f.fund_type=4 AND d.trade_count>0 AND d.observation_date BETWEEN ? AND ?
      ORDER BY d.fund_id, d.observation_date
    ''', ((requested - timedelta(days=104)).isoformat(), requested_day))
    for row in rows:
        close, previous = _number(row['closing_price']), _number(row['yesterday_price'])
        ratio = close / previous if close and previous and previous > 0 else 0
        history[row['fund_id']].append((date.fromisoformat(row['observation_date']), ratio))

    rates = {}
    for fund_id, points in history.items():
        end = points[-1][0]
        if (requested - end).days > 7:
            continue
        for period, days in (('monthly', 30), ('quarterly', 90)):
            cutoff = end - timedelta(days=days)
            start_index = next((i for i in range(len(points) - 1, -1, -1) if points[i][0] <= cutoff), None)
            if start_index is None:
                continue
            start = points[start_index][0]
            window = points[start_index + 1:]
            if (cutoff - start).days > 7 or any(not 0.5 <= ratio <= 1.5 for _, ratio in window):
                continue
            if any((current[0] - previous[0]).days > 7 for previous, current in zip(points[start_index:], window)):
                continue
            growth = math.prod(ratio for _, ratio in window)
            rates.setdefault(fund_id, {})[period] = {
                'annualized': (growth ** (365 / (end - start).days) - 1) * 100,
                'periodReturn': (growth - 1) * 100,
                'startDate': start.isoformat(),
                'endDate': end.isoformat(),
            }
    return {'requestedDate': requested_day, 'rates': rates}
