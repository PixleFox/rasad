"""Historical total AUM for the selected asset-management companies."""

import json
from collections import Counter, defaultdict
from datetime import date

from fund_master_store import resolve_from_map
from manager_rank_history import manager_identity, positive


MANAGER_BENCHMARKS = (
    ('آبان', 'آبان'), ('زاگرس', 'زاگرس'), ('ویستا', 'ویستا'),
    ('پاداشسرمایه', 'پاداش'), ('معیار', 'معیار'), ('خطارزش', 'خط ارزش'),
    ('آسمان', 'آسمان'), ('نوویرا', 'نوویرا'), ('آرمانآتی', 'آرمان آتی'),
)
TARGET_IDS = {manager_id for manager_id, _label in MANAGER_BENCHMARKS}


def iso_day(value):
    raw = str(value or '').strip()[:10]
    try:
        return date.fromisoformat(raw).isoformat()
    except ValueError:
        return None


def sample_days(days, maximum):
    if len(days) <= maximum:
        return days
    indexes = {round(index * (len(days) - 1) / (maximum - 1)) for index in range(maximum)}
    return [day for index, day in enumerate(days) if index in indexes]


def remove_partial_points(points):
    """Drop only obvious one-snapshot coverage collapses; never interpolate."""
    if len(points) < 3:
        return points
    cleaned = []
    for index, point in enumerate(points):
        if index == 0 or index == len(points) - 1:
            cleaned.append(point)
            continue
        previous, following = points[index - 1], points[index + 1]
        neighbor_count = min(previous['fundCount'], following['fundCount'])
        neighbor_aum = min(previous['value'], following['value'])
        count_collapse = neighbor_count >= 2 and point['fundCount'] < neighbor_count * 0.7
        aum_collapse = neighbor_aum > 0 and point['value'] < neighbor_aum * 0.7
        if not (count_collapse and aum_collapse):
            cleaned.append(point)
    return cleaned


def calculate_manager_aum_benchmark(db, start_day, end_day, max_points=240):
    start = iso_day(start_day)
    end = iso_day(end_day)
    if not start or not end or start > end:
        raise ValueError('invalid date range')
    maximum = max(40, min(int(max_points or 240), 320))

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
    sampled = sample_days(requested_days, maximum)
    if sampled:
        placeholders = ','.join('?' for _ in sampled)
        rows = db.execute(f'''
          SELECT snapshot_date, items_json FROM fipiran_snapshots
          WHERE snapshot_date IN ({placeholders}) ORDER BY snapshot_date
        ''', sampled).fetchall()
    else:
        rows = []

    mapping = {
        (row['source'], row['source_key']): row['fund_id']
        for row in db.execute('SELECT source, source_key, fund_id FROM fund_source_identity')
    }
    master_managers = {
        row['fund_id']: manager_identity(row['manager'])[0]
        for row in db.execute("SELECT fund_id, manager FROM fund_master WHERE status != 'alias'")
    }

    snapshots_by_day = {}
    excluded = []
    for row in rows:
        requested = iso_day(row['snapshot_date'])
        items = json.loads(row['items_json'])
        observed_days = [iso_day(item.get('_rasadDataDate')) or iso_day(item.get('date')) for item in items]
        observed_days = [day for day in observed_days if day]
        effective = Counter(observed_days).most_common(1)[0][0] if observed_days else requested
        if not effective or abs((date.fromisoformat(effective) - date.fromisoformat(requested)).days) > 7:
            excluded.append({'date': requested, 'reason': 'source_date_mismatch'})
            continue

        totals = defaultdict(float)
        funds = defaultdict(set)
        for item in items:
            source_manager = manager_identity(item.get('manager'))[0]
            fund_id = None
            manager_id = source_manager
            if source_manager not in TARGET_IDS:
                if source_manager:
                    continue
                fund_id = resolve_from_map(item, mapping)
                manager_id = master_managers.get(fund_id)
            if manager_id not in TARGET_IDS:
                continue
            fund_id = fund_id or resolve_from_map(item, mapping)
            if not fund_id or fund_id in funds[manager_id]:
                continue
            observed = iso_day(item.get('_rasadDataDate')) or iso_day(item.get('date'))
            if observed and abs((date.fromisoformat(observed) - date.fromisoformat(effective)).days) > 14:
                continue
            aum = positive(item.get('fundSize')) or positive(item.get('netAsset'))
            if not aum:
                continue
            funds[manager_id].add(fund_id)
            totals[manager_id] += aum

        snapshot = {
            'date': effective,
            'groups': {
                manager_id: {
                    'value': round(totals[manager_id] / 1e10, 2),
                    'fundCount': len(funds[manager_id]),
                }
                for manager_id in totals
            },
        }
        current = snapshots_by_day.get(effective)
        if current is None or sum(group['fundCount'] for group in snapshot['groups'].values()) > sum(group['fundCount'] for group in current['groups'].values()):
            snapshots_by_day[effective] = snapshot

    series = defaultdict(list)
    for snapshot in sorted(snapshots_by_day.values(), key=lambda item: item['date']):
        for manager_id, group in snapshot['groups'].items():
            series[manager_id].append({'date': snapshot['date'], **group})

    funds = []
    accepted_dates = set()
    for manager_id, label in MANAGER_BENCHMARKS:
        points = remove_partial_points(series[manager_id])
        accepted_dates.update(point['date'] for point in points)
        funds.append({
            'id': manager_id,
            'symbol': label,
            'series': points,
            'current': points[-1] if points else None,
            'firstObservation': points[0]['date'] if points else None,
        })

    return {
        'schemaVersion': 2,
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
