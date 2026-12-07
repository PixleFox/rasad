"""Historical AUM series for the fixed Benchmark fund set."""

import json
from collections import Counter
from datetime import date

from fund_master_store import resolve_from_map


BENCHMARK_FUNDS = (
    ('ins:48287767791629523', 'رشد'),
    ('ins:65249046611427924', 'فردا'),
    ('ins:26780282166315918', 'ثبات'),
    ('ins:30282299500988269', 'آکورد'),
    ('ins:37073830945037165', 'آفاق'),
    ('ins:42670427020727409', 'کاج'),
    ('ins:1241998328504490', 'نشان'),
    ('ins:43009306066217458', 'دامون'),
    ('ins:15420554853151242', 'ثمر'),
    ('ins:71076372178147339', 'داریک'),
)


def _iso_day(value):
    raw = str(value or '').strip()[:10]
    try:
        parsed = date.fromisoformat(raw)
        return parsed.isoformat() if parsed.year >= 2000 else None
    except ValueError:
        return None


def _positive(value):
    try:
        parsed = float(value)
        return parsed if parsed > 0 else None
    except (TypeError, ValueError):
        return None


def _sample_days(days, maximum):
    if len(days) <= maximum:
        return days
    indexes = {round(index * (len(days) - 1) / (maximum - 1)) for index in range(maximum)}
    return [day for index, day in enumerate(days) if index in indexes]


def _identity_map(db):
    return {
        (row['source'], row['source_key']): row['fund_id']
        for row in db.execute('SELECT source, source_key, fund_id FROM fund_source_identity')
    }


def calculate_fund_aum_benchmark(db, start_day, end_day, max_points=220):
    start = _iso_day(start_day)
    end = _iso_day(end_day)
    if not start or not end or start > end:
        raise ValueError('invalid date range')
    maximum = max(40, min(int(max_points or 220), 320))
    target_ids = {fund_id for fund_id, _label in BENCHMARK_FUNDS}
    labels = dict(BENCHMARK_FUNDS)

    available = db.execute('''
      SELECT MIN(snapshot_date), MAX(snapshot_date) FROM fipiran_snapshots
      WHERE snapshot_date >= '2000-01-01'
    ''').fetchone()
    if not available or not available[0]:
        return {'availableStart': None, 'availableEnd': None, 'funds': [], 'dates': []}

    effective_start = max(start, available[0])
    effective_end = min(end, available[1])
    requested_days = [row['snapshot_date'] for row in db.execute('''
      SELECT snapshot_date FROM fipiran_snapshots
      WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date
    ''', (effective_start, effective_end)).fetchall()]
    sampled_days = _sample_days(requested_days, maximum)
    if sampled_days:
        placeholders = ','.join('?' for _ in sampled_days)
        rows = db.execute(f'''
          SELECT snapshot_date, items_json FROM fipiran_snapshots
          WHERE snapshot_date IN ({placeholders}) ORDER BY snapshot_date
        ''', sampled_days).fetchall()
    else:
        rows = []

    mapping = _identity_map(db)
    points = {fund_id: [] for fund_id in target_ids}
    excluded = []
    accepted_dates = set()
    for row in rows:
        requested = _iso_day(row['snapshot_date'])
        items = json.loads(row['items_json'])
        observations = []
        resolved_items = []
        for item in items:
            fund_id = resolve_from_map(item, mapping)
            if fund_id not in target_ids:
                continue
            observed = _iso_day(item.get('_rasadDataDate')) or _iso_day(item.get('date')) or requested
            if observed:
                observations.append(observed)
            resolved_items.append((fund_id, observed, item))
        if not resolved_items:
            continue
        effective = Counter(observations).most_common(1)[0][0] if observations else requested
        if not effective or abs((date.fromisoformat(effective) - date.fromisoformat(requested)).days) > 7:
            excluded.append({'date': requested, 'reason': 'source_date_mismatch'})
            continue
        seen = set()
        for fund_id, observed, item in resolved_items:
            if fund_id in seen or (observed and abs((date.fromisoformat(observed) - date.fromisoformat(effective)).days) > 14):
                continue
            aum = _positive(item.get('fundSize')) or _positive(item.get('netAsset'))
            if not aum:
                continue
            seen.add(fund_id)
            points[fund_id].append({'date': effective, 'value': round(aum / 1e10, 2)})
            accepted_dates.add(effective)

    funds = []
    for fund_id, label in BENCHMARK_FUNDS:
        by_day = {}
        for point in points[fund_id]:
            by_day[point['date']] = point
        series = [by_day[day] for day in sorted(by_day)]
        funds.append({
            'id': fund_id,
            'symbol': label,
            'series': series,
            'current': series[-1] if series else None,
            'firstObservation': series[0]['date'] if series else None,
        })

    return {
        'schemaVersion': 1,
        'availableStart': available[0],
        'availableEnd': available[1],
        'startDate': min(accepted_dates) if accepted_dates else effective_start,
        'endDate': max(accepted_dates) if accepted_dates else effective_end,
        'sourceSnapshotCount': len(requested_days),
        'sampledSnapshotCount': len(rows),
        'excludedSnapshots': excluded,
        'dates': sorted(accepted_dates),
        'funds': funds,
    }
