#!/usr/bin/env python3
"""Daily category cash-flow history from persisted Fipiran observations."""

import json
from collections import Counter
from datetime import date, timedelta

from fund_master_store import resolve_from_map
from fund_unit_adjustments import comparable_flow, positive


CATEGORIES = (
    ('fixedIncome', 'درآمد ثابت', {4}),
    ('leveraged', 'اهرمی', {22}),
    ('equity', 'سهامی کلاسیک', {6}),
    ('sector', 'بخشی', {21}),
    ('mixed', 'مختلط', {7}),
    ('commodity', 'کالایی', {5}),
    ('index', 'شاخصی', {23}),
    ('other', 'سایر', None),
)
NAMED_TYPES = set().union(*(types for _, _, types in CATEGORIES if types))


def _positive(value):
    return positive(value)


def _category_key(fund_type):
    try:
        fund_type = int(fund_type)
    except (TypeError, ValueError):
        return 'other'
    for key, _, types in CATEGORIES:
        if types and fund_type in types:
            return key
    return 'other'


def snapshot_effective_date(items, fallback):
    dates = []
    for item in items:
        value = str(item.get('date') or '')[:10]
        try:
            dates.append(date.fromisoformat(value).isoformat())
        except ValueError:
            pass
    return Counter(dates).most_common(1)[0][0] if dates else fallback


def _observations(items, source_mapping, type_by_fund):
    observations = {}
    for item in items:
        fund_id = resolve_from_map(item, source_mapping)
        if not fund_id:
            continue
        units = _positive(item.get('investedUnits'))
        nav = (_positive(item.get('cancelNav')) or
               _positive(item.get('statisticalNav')) or
               _positive(item.get('issueNav')))
        if units is None or nav is None:
            continue
        observations[fund_id] = {
            'units': units,
            'nav': nav,
            'date': str(item.get('date') or item.get('_rasadDataDate') or '')[:10] or None,
            'category': _category_key(type_by_fund.get(fund_id, item.get('fundType'))),
        }
    return observations


def calculate_category_flow_history(db, start_day, end_day):
    """Return daily subscription/redemption flow, excluding NAV price movement."""
    start = date.fromisoformat(start_day)
    end = date.fromisoformat(end_day)
    if end < start or (end - start).days > 370:
        raise ValueError('invalid range')

    previous_limit = (start - timedelta(days=14)).isoformat()
    rows = db.execute('''
      SELECT snapshot_date, items_json
      FROM fipiran_snapshots
      WHERE snapshot_date BETWEEN ? AND ?
      ORDER BY snapshot_date
    ''', (previous_limit, end.isoformat())).fetchall()
    if not rows:
        return {'startDate': start_day, 'endDate': end_day, 'categories': [], 'points': []}

    source_mapping = {
        (row['source'], row['source_key']): row['fund_id']
        for row in db.execute('SELECT source, source_key, fund_id FROM fund_source_identity')
    }
    type_by_fund = {
        row['fund_id']: row['fund_type']
        for row in db.execute("SELECT fund_id, fund_type FROM fund_master WHERE status='active'")
    }
    snapshots = []
    for row in rows:
        items = json.loads(row['items_json'])
        snapshots.append((
            row['snapshot_date'],
            snapshot_effective_date(items, row['snapshot_date']),
            _observations(items, source_mapping, type_by_fund),
        ))

    points = []
    previous = None
    for _snapshot_day, effective_day, current in snapshots:
        if previous is None:
            previous = current
            continue
        effective_date = date.fromisoformat(effective_day)
        if effective_date < start or effective_date > end:
            previous = current
            continue

        changed = False
        totals_rial = {key: 0.0 for key, _, _ in CATEGORIES}
        counts = {key: 0 for key, _, _ in CATEGORIES}
        for fund_id, current_fund in current.items():
            previous_fund = previous.get(fund_id)
            if previous_fund is None:
                continue
            observed = current_fund.get('date') or effective_day
            previous_observed = previous_fund.get('date') or ''
            if observed > effective_day or (previous_observed and observed <= previous_observed):
                continue
            flow, status = comparable_flow(fund_id, previous_fund, current_fund, previous_observed, observed)
            if flow is None:
                continue
            if current_fund['units'] != previous_fund['units']:
                changed = True
            key = current_fund['category']
            totals_rial[key] += flow
            counts[key] += 1

        # A fully unchanged persisted snapshot means the source had no new
        # observation. Do not present missing/stale data as a fabricated zero.
        if changed:
            points.append({
                'date': effective_day,
                'values': {
                    key: round(totals_rial[key] / 1e10, 3) if counts[key] else None
                    for key, _, _ in CATEGORIES
                },
            })
        previous = current

    # Several requested snapshot keys can point to the same official source
    # day. Keep only the final observation for that real data date.
    points = list({point['date']: point for point in points}.values())
    points.sort(key=lambda point: point['date'])

    # Prefer the durable per-fund facts once the 17:00 collector has stored
    # them. Historical snapshot calculation remains only as a backfill path.
    try:
        stored_rows = db.execute('''
          SELECT flow_date, category_key, SUM(flow_rial) AS flow_rial
          FROM fund_daily_flows
          WHERE flow_date BETWEEN ? AND ? AND flow_rial IS NOT NULL
          GROUP BY flow_date, category_key ORDER BY flow_date
        ''', (start_day, end_day)).fetchall()
    except Exception:
        stored_rows = []
    if stored_rows:
        # Stored rows are authoritative for their own dates, but the collector
        # may legitimately have gaps.  Do not let one stored day erase every
        # other valid snapshot-derived day in the requested range.
        merged_points = {point['date']: point for point in points}
        stored = {}
        for row in stored_rows:
            stored.setdefault(row['flow_date'], {key: None for key, _, _ in CATEGORIES})
            stored[row['flow_date']][row['category_key']] = round(row['flow_rial'] / 1e10, 3)
        for day, values in stored.items():
            merged_points[day] = {'date': day, 'values': values}
        points = [merged_points[day] for day in sorted(merged_points)]

    categories = []
    for key, label, _ in CATEGORIES:
        values = [point['values'].get(key) for point in points]
        valid = [value for value in values if value is not None]
        categories.append({
            'key': key,
            'label': label,
            'total': round(sum(valid), 3) if valid else None,
            'observations': len(valid),
        })
    return {
        'startDate': points[0]['date'] if points else start_day,
        'endDate': points[-1]['date'] if points else end_day,
        'unit': 'billion_toman',
        'method': 'delta_units_x_end_nav',
        'storage': 'hybrid' if stored_rows and len(points) > len({row['flow_date'] for row in stored_rows}) else ('fund_daily_flows' if stored_rows else 'snapshot_backfill'),
        'categories': categories,
        'points': points,
    }


def calculate_fund_flow_history(db, fund_id, start_day, end_day):
    """Return persisted daily subscription/redemption flow for one canonical fund."""
    start = date.fromisoformat(start_day)
    end = date.fromisoformat(end_day)
    if not fund_id or len(fund_id) > 180 or end < start or (end - start).days > 370:
        raise ValueError('invalid range')
    rows = db.execute('''
      SELECT flow_date, flow_rial, units_start, units_end, nav_end,
             previous_observation_date, source_date, status, calculated_at
      FROM fund_daily_flows
      WHERE fund_id=? AND flow_date BETWEEN ? AND ?
      ORDER BY flow_date
    ''', (fund_id, start_day, end_day)).fetchall()
    points = []
    for row in rows:
        flow_rial = row['flow_rial']
        points.append({
            'date': row['flow_date'],
            'flowBT': round(float(flow_rial) / 1e10, 3) if flow_rial is not None else None,
            'unitsStart': row['units_start'],
            'unitsEnd': row['units_end'],
            'navEnd': row['nav_end'],
            'sourceDate': row['source_date'],
            'status': row['status'],
        })
    valid = [point['flowBT'] for point in points if point['flowBT'] is not None]
    return {
        'fundId': fund_id,
        'startDate': points[0]['date'] if points else start_day,
        'endDate': points[-1]['date'] if points else end_day,
        'unit': 'billion_toman',
        'method': 'delta_units_x_end_nav',
        'summary': {
            'totalBT': round(sum(valid), 3) if valid else None,
            'positiveDays': sum(1 for value in valid if value > 0),
            'negativeDays': sum(1 for value in valid if value < 0),
            'observations': len(valid),
        },
        'points': points,
    }
