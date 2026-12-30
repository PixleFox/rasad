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


def _dated(value, requested):
    try:
        observed = date.fromisoformat(str(value or '')[:10])
    except (ValueError, TypeError):
        return None
    return observed.isoformat() if observed <= requested and _is_iran_workday(observed) else None


def _five_recent(points, sessions, requested, source):
    days = sorted(sessions)[-5:]
    if len(days) != 5 or (requested - date.fromisoformat(days[-1])).days > 5:
        return None
    if (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days > 12:
        return None
    if any(day not in points or points[day] is None for day in days):
        return None
    values = [points[day] for day in days]
    average = sum(values) / len(values)
    if not math.isfinite(average):
        return None
    return {
        'averageDailyRate': round(average, 6),
        'observationCount': 5,
        'startDate': days[0],
        'endDate': days[-1],
        'source': source,
    }


def calculate_fixed_income_daily_rates(db, requested_day, working_days=5, lookback_days=21):
    requested = date.fromisoformat(str(requested_day))
    if working_days != 5:
        raise ValueError('workingDays must be 5')
    start_day = (requested - timedelta(days=lookback_days)).isoformat()
    fixed_rows = db.execute("""
      SELECT fund_id, trade_method, ins_code, symbol FROM fund_master
      WHERE fund_type=4 AND status='active'
    """).fetchall()
    etf = {r['fund_id'] for r in fixed_rows if (r['ins_code'] and r['symbol']) or r['trade_method'] == 'Negotiable'}
    issuance = {r['fund_id'] for r in fixed_rows if r['trade_method'] == 'IssuanceAndCancellation'} - etf

    tsetmc_points = defaultdict(dict)
    market_sessions = set()
    for row in db.execute("""
      SELECT d.fund_id, d.observation_date, d.closing_price, d.yesterday_price
      FROM fund_tsetmc_daily d JOIN fund_master f ON f.fund_id=d.fund_id
      WHERE f.fund_type=4 AND f.status='active' AND d.trade_count>0
        AND d.observation_date BETWEEN ? AND ?
      ORDER BY d.observation_date
    """, (start_day, requested.isoformat())).fetchall():
        fund_id = row['fund_id']
        day = _dated(row['observation_date'], requested)
        if fund_id not in etf or not day:
            continue
        market_sessions.add(day)
        close = _number(row['closing_price'])
        reference = _number(row['yesterday_price'])
        ratio = close / reference if close and reference and reference > 0 else None
        # Same official adjusted previous-price basis as the Rasad TSETMC
        # market index. Never blend raw last trade with close, or replace with NAV.
        if ratio is not None and 0.5 <= ratio <= 1.5:
            tsetmc_points[fund_id][day] = (ratio - 1) * 100

    source_rows = db.execute("""
      SELECT source_key, fund_id FROM fund_source_identity WHERE source='fipiran'
    """).fetchall()
    fund_by_source = {row['source_key']: row['fund_id'] for row in source_rows}
    fipiran_points = defaultdict(dict)
    fipiran_sessions = set()
    snapshots = db.execute("""
      SELECT snapshot_date, items_json FROM fipiran_snapshots
      WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date
    """, (start_day, requested.isoformat())).fetchall()
    for snapshot in snapshots:
        for item in json.loads(snapshot['items_json']):
            fund_id = fund_by_source.get(_fipiran_source_key(item))
            if fund_id not in etf | issuance:
                continue
            observed = _dated(item.get('date'), requested)
            if not any((_number(item.get(k)) or 0)>0 for k in ('cancelNav','statisticalNav','issueNav')):continue
            if not observed or observed < start_day:
                continue
            rate = _number(item.get('dailyEfficiency'))
            if rate is None or not -100 < rate < 100:
                continue
            fipiran_sessions.add(observed)
            fipiran_points[fund_id][observed] = rate

    rates = {}
    for ids, points, sessions, source in (
        (etf | issuance, fipiran_points, fipiran_sessions, 'fipiran-daily-efficiency'),
        (etf, tsetmc_points, market_sessions, 'tsetmc-market'),
    ):
        for fund_id in ids:
            available = points.get(fund_id, {})
            # Fipiran does not publish all funds on a common intraday
            # timetable. Use that fund's latest five dated workday reports,
            # provided the series is recent and the window stays bounded.
            if fund_id in rates:continue
            fund_sessions = sessions if source=='tsetmc-market' else available
            result = _five_recent(available, fund_sessions, requested, source)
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
