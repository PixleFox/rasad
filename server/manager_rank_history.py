"""Historical manager rankings built from stable fund identities.

The snapshot key is not trusted as an observation date. Fipiran may return a
nearest/current snapshot for an old request, so every point is dated from the
rows themselves and future/mismatched snapshots are rejected.
"""

import json
import math
import os
import re
from collections import Counter, defaultdict, deque
from datetime import date, timedelta
from functools import lru_cache
from statistics import median

from db import connect as database_connect, is_postgres

from fund_master_store import resolve_from_map


from manager_catalog import manager_identity, display_name


def positive(value):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) and parsed > 0 else None
    except (TypeError, ValueError):
        return None


def iso_day(value):
    raw = str(value or '').strip()[:10]
    try:
        return date.fromisoformat(raw).isoformat()
    except ValueError:
        return None


def row_day(item):
    return iso_day(item.get('_rasadDataDate')) or iso_day(item.get('date'))


def rank(values):
    ordered = sorted(values.items(), key=lambda pair: (-pair[1], pair[0]))
    return {manager_id: index for index, (manager_id, _value) in enumerate(ordered, 1)}


def sample_days(days, maximum):
    if len(days) <= maximum:
        return days
    indexes = {round(index * (len(days) - 1) / (maximum - 1)) for index in range(maximum)}
    return [day for index, day in enumerate(days) if index in indexes]


def load_identity_context(db):
    masters = {}
    for row in db.execute('''
      SELECT fund_id, manager, initiation_date, status FROM fund_master
      WHERE status != 'alias'
    '''):
        manager_id, core, entity_type = manager_identity(row['manager'])
        masters[row['fund_id']] = {
            'managerId': manager_id, 'core': core, 'type': entity_type,
            'initiationDate': iso_day(row['initiation_date']),
        }
    mapping = {
        (row['source'], row['source_key']): row['fund_id']
        for row in db.execute('SELECT source, source_key, fund_id FROM fund_source_identity')
    }
    return masters, mapping


def build_snapshot(requested_day, items, masters, mapping):
    dated = [row_day(item) for item in items]
    dated = [day for day in dated if day]
    effective_day = Counter(dated).most_common(1)[0][0] if dated else requested_day
    if abs((date.fromisoformat(effective_day) - date.fromisoformat(requested_day)).days) > 7:
        return None, 'source_date_mismatch'

    groups = {}
    effective = date.fromisoformat(effective_day)
    resolved = set()
    for item in items:
        observed_day = row_day(item)
        if observed_day:
            lag = (effective - date.fromisoformat(observed_day)).days
            if lag < 0 or lag > 14:
                continue
        fund_id = resolve_from_map(item, mapping)
        master = masters.get(fund_id)
        if not master or fund_id in resolved:
            continue
        initiated = master['initiationDate']
        if initiated and initiated > effective_day:
            continue
        # Keep the stable master identity when it is populated, but do not drop
        # a resolved fund merely because manager enrichment in the master is
        # still incomplete. The normalized source manager is the fallback.
        source_manager_id, source_core, source_type = manager_identity(item.get('manager'))
        manager_id = master['managerId'] or source_manager_id
        core = master['core'] if master['managerId'] else source_core
        entity_type = master['type'] if master['managerId'] else source_type
        if not manager_id:
            continue
        resolved.add(fund_id)
        group = groups.setdefault(manager_id, {'core': core, 'types': set(), 'funds': {}})
        if entity_type:
            group['types'].add(entity_type)
        group['funds'][fund_id] = positive(item.get('fundSize')) or positive(item.get('netAsset'))

    if not groups:
        return None, 'no_resolved_funds'
    return {
        'date': effective_day,
        'groups': groups,
        'fundCount': len(resolved),
        'managerCount': len(groups),
        'totalAum': sum(value for group in groups.values() for value in group['funds'].values() if value),
    }, None


def healthy_snapshots(snapshots):
    """Remove partial loads while preserving genuine gradual market growth."""
    accepted, excluded = [], []
    for index, snapshot in enumerate(snapshots):
        center = date.fromisoformat(snapshot['date'])
        neighbors = [candidate for offset, candidate in enumerate(snapshots)
                     if offset != index and abs((date.fromisoformat(candidate['date']) - center).days) <= 45]
        if len(neighbors) < 4:
            accepted.append(snapshot)
            continue
        fund_ratio = snapshot['fundCount'] / max(1, median(item['fundCount'] for item in neighbors))
        manager_ratio = snapshot['managerCount'] / max(1, median(item['managerCount'] for item in neighbors))
        aum_ratio = snapshot['totalAum'] / max(1, median(item['totalAum'] for item in neighbors))
        if fund_ratio >= 0.78 and manager_ratio >= 0.78 and 0.62 <= aum_ratio <= 1.62:
            accepted.append(snapshot)
        else:
            excluded.append({'date': snapshot['date'], 'reason': 'partial_or_outlier_snapshot'})
    return accepted, excluded


def snapshot_metric_points(snapshots):
    points = defaultdict(lambda: {'aum': [], 'fundCount': []})
    names = {}
    for snapshot in snapshots:
        aum_values, count_values = {}, {}
        for manager_id, group in snapshot['groups'].items():
            aum = sum(value for value in group['funds'].values() if value)
            fund_count = len(group['funds'])
            if aum > 0:
                aum_values[manager_id] = aum
            if fund_count:
                count_values[manager_id] = fund_count
            names[manager_id] = display_name(group['core'], group['types'])
        aum_ranks, count_ranks = rank(aum_values), rank(count_values)
        for manager_id, value in aum_values.items():
            points[manager_id]['aum'].append({'date': snapshot['date'], 'rank': aum_ranks[manager_id], 'value': round(value / 1e13, 2)})
        for manager_id, value in count_values.items():
            points[manager_id]['fundCount'].append({'date': snapshot['date'], 'rank': count_ranks[manager_id], 'value': value})
    return points, names


def stored_flow_points(db, masters, start_day, end_day):
    query_start = (date.fromisoformat(start_day) - timedelta(days=31)).isoformat()
    rows = db.execute('''
      SELECT flow_date, fund_id, flow_rial FROM fund_daily_flows
      WHERE flow_date BETWEEN ? AND ? AND flow_rial IS NOT NULL
      ORDER BY flow_date, fund_id
    ''', (query_start, end_day)).fetchall()
    if not rows:
        return {}, {}, None

    daily = defaultdict(lambda: defaultdict(float))
    manager_names = defaultdict(lambda: {'core': '', 'types': set()})
    for row in rows:
        master = masters.get(row['fund_id'])
        if not master or not master['managerId']:
            continue
        manager_id = master['managerId']
        daily[row['flow_date']][manager_id] += float(row['flow_rial'])
        manager_names[manager_id]['core'] = master['core']
        if master['type']:
            manager_names[manager_id]['types'].add(master['type'])

    first_stored = min(daily) if daily else None
    queues = defaultdict(deque)
    points = defaultdict(list)
    for day in sorted(daily):
        current = date.fromisoformat(day)
        for manager_id, value in daily[day].items():
            queues[manager_id].append((current, value))
        for queue in queues.values():
            while queue and (current - queue[0][0]).days > 29:
                queue.popleft()
        if not first_stored or (current - date.fromisoformat(first_stored)).days < 29 or day < start_day:
            continue
        values = {manager_id: sum(value for _date, value in queue) for manager_id, queue in queues.items() if queue}
        ranks = rank(values)
        for manager_id, value in values.items():
            points[manager_id].append({'date': day, 'rank': ranks[manager_id], 'value': round(value / 1e10, 2)})
    names = {manager_id: display_name(item['core'], item['types']) for manager_id, item in manager_names.items()}
    return points, names, first_stored


def calculate_manager_rank_history(db_path, start_date=None, end_date=None, max_points=180):
    if is_postgres():
        with database_connect(db_path) as db:
            revision_row = db.execute("SELECT COUNT(*) AS count, COALESCE(MAX(fetched_at), '') AS latest FROM fipiran_snapshots").fetchone()
            revision = f"{revision_row['count']}:{revision_row['latest']}"
    else:
        revision = os.stat(db_path).st_mtime_ns
    return _calculate_manager_rank_history(db_path, start_date, end_date, max_points, revision)


@lru_cache(maxsize=24)
def _calculate_manager_rank_history(db_path, start_date, end_date, max_points, _revision):
    maximum = max(40, min(int(max_points or 180), 260))
    with database_connect(db_path) as db:
        available = db.execute('SELECT MIN(snapshot_date), MAX(snapshot_date) FROM fipiran_snapshots').fetchone()
        if not available or not available[0]:
            return {'availableStart': None, 'availableEnd': None, 'managers': [], 'metricDates': {}}
        start = max(start_date or available[0], available[0])
        requested_end = end_date or available[1]
        end = min(requested_end, available[1])
        all_requested_days = [row['snapshot_date'] for row in db.execute('''
          SELECT snapshot_date FROM fipiran_snapshots
          WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date
        ''', (start, end)).fetchall()]
        requested_days = sample_days(all_requested_days, maximum)
        if requested_days:
            placeholders = ','.join('?' for _ in requested_days)
            raw_rows = db.execute(f'''
              SELECT snapshot_date, items_json FROM fipiran_snapshots
              WHERE snapshot_date IN ({placeholders}) ORDER BY snapshot_date
            ''', requested_days).fetchall()
        else:
            raw_rows = []
        masters, mapping = load_identity_context(db)

        candidates, excluded = [], []
        for row in raw_rows:
            snapshot, reason = build_snapshot(row['snapshot_date'], json.loads(row['items_json']), masters, mapping)
            if snapshot:
                candidates.append(snapshot)
            else:
                excluded.append({'date': row['snapshot_date'], 'reason': reason})

        by_effective_day = {}
        for snapshot in candidates:
            current = by_effective_day.get(snapshot['date'])
            if current is None or snapshot['fundCount'] > current['fundCount']:
                by_effective_day[snapshot['date']] = snapshot
        snapshots, outliers = healthy_snapshots(sorted(by_effective_day.values(), key=lambda item: item['date']))
        excluded.extend(outliers)

        metric_points, names = snapshot_metric_points(snapshots)
        flow_points, flow_names, first_flow_day = stored_flow_points(db, masters, start, requested_end)
        names.update(flow_names)
        all_manager_ids = set(metric_points) | set(flow_points)

        full_metric_dates = {
            'aum': sorted({point['date'] for item in metric_points.values() for point in item['aum']}),
            'fundCount': sorted({point['date'] for item in metric_points.values() for point in item['fundCount']}),
            'flow': sorted({point['date'] for item in flow_points.values() for point in item}),
        }
        metric_dates = {key: sample_days(days, maximum) for key, days in full_metric_dates.items()}
        keep = {key: set(days) for key, days in metric_dates.items()}

        managers = []
        for manager_id in all_manager_ids:
            series = {
                'aum': [point for point in metric_points[manager_id]['aum'] if point['date'] in keep['aum']],
                'fundCount': [point for point in metric_points[manager_id]['fundCount'] if point['date'] in keep['fundCount']],
                'flow': [point for point in flow_points.get(manager_id, []) if point['date'] in keep['flow']],
            }
            current = {key: values[-1] if values else None for key, values in series.items()}
            managers.append({'id': manager_id, 'name': names.get(manager_id, manager_id), 'current': current, 'series': series})

        managers.sort(key=lambda item: (
            item['current']['aum'] is None,
            item['current']['aum']['rank'] if item['current']['aum'] else 10 ** 6,
            item['name'],
        ))
        return {
            'schemaVersion': 3,
            'availableStart': available[0], 'availableEnd': available[1],
            'startDate': snapshots[0]['date'] if snapshots else start,
            'endDate': snapshots[-1]['date'] if snapshots else end,
            'metricDates': metric_dates,
            'metricSourcePointCount': {key: len(days) for key, days in full_metric_dates.items()},
            'sourceSnapshotCount': len(all_requested_days),
            'flowAvailableStart': first_flow_day,
            'excludedSnapshots': sorted(excluded, key=lambda item: item['date']),
            'managers': managers,
        }
