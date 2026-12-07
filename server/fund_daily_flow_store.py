#!/usr/bin/env python3
"""Persist one daily subscription/redemption flow observation per fund."""

import json
from datetime import date, datetime, timedelta, timezone

from fund_flow_history import _category_key, _observations, snapshot_effective_date
from fund_master_store import resolve_from_map
from fund_unit_adjustments import comparable_flow


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS fund_daily_flows (
        flow_date TEXT NOT NULL,
        fund_id TEXT NOT NULL,
        category_key TEXT NOT NULL,
        flow_rial REAL,
        units_start REAL,
        units_end REAL NOT NULL,
        nav_end REAL NOT NULL,
        previous_observation_date TEXT,
        source_date TEXT,
        status TEXT NOT NULL,
        calculated_at TEXT NOT NULL,
        PRIMARY KEY(flow_date, fund_id)
      );
      CREATE INDEX IF NOT EXISTS fund_daily_flows_date_category_idx
        ON fund_daily_flows(flow_date, category_key);
      CREATE TABLE IF NOT EXISTS fund_daily_flow_coverage (
        flow_date TEXT NOT NULL,
        fund_id TEXT NOT NULL,
        category_key TEXT NOT NULL,
        has_flow INTEGER NOT NULL,
        status TEXT NOT NULL,
        calculated_at TEXT NOT NULL,
        PRIMARY KEY(flow_date, fund_id)
      );
      CREATE INDEX IF NOT EXISTS fund_daily_flow_coverage_date_status_idx
        ON fund_daily_flow_coverage(flow_date, status);
      CREATE TABLE IF NOT EXISTS fund_daily_flow_runs (
        flow_date TEXT PRIMARY KEY,
        source_snapshot_date TEXT,
        previous_snapshot_date TEXT,
        fund_count INTEGER NOT NULL,
        changed_fund_count INTEGER NOT NULL,
        status TEXT NOT NULL,
        calculated_at TEXT NOT NULL
      );
    ''')


def _source_context(db):
    source_mapping = {
        (row['source'], row['source_key']): row['fund_id']
        for row in db.execute('SELECT source, source_key, fund_id FROM fund_source_identity')
    }
    type_by_fund = {
        row['fund_id']: row['fund_type']
        for row in db.execute("SELECT fund_id, fund_type FROM fund_master WHERE status='active'")
    }
    return source_mapping, type_by_fund


def store_snapshot_pair(db, flow_date, current_items, previous_items, previous_date=None):
    ensure_schema(db)
    source_mapping, type_by_fund = _source_context(db)
    current = _observations(current_items, source_mapping, type_by_fund)
    previous = _observations(previous_items or [], source_mapping, type_by_fund)
    now = datetime.now(timezone.utc).isoformat()
    changed = sum(
        1 for fund_id, fund in current.items()
        if fund_id in previous and fund['units'] != previous[fund_id]['units']
    )
    source_status = 'stored' if changed else 'unchanged_source'
    rows = []
    raw_by_fund = {}
    for item in current_items:
        fund_id = resolve_from_map(item, source_mapping)
        if fund_id:
            raw_by_fund[fund_id] = item
    for fund_id, fund in current.items():
        prior = previous.get(fund_id)
        source_day = fund.get('date') or flow_date
        prior_day = (prior or {}).get('date') or previous_date
        flow_rial, status = comparable_flow(fund_id, prior, fund, prior_day, source_day)
        if source_day > flow_date or (prior_day and source_day <= prior_day):
            flow_rial, status = None, 'incomparable_source_dates'
        elif not changed and status == 'stored':
            flow_rial, status = None, 'unchanged_source'
        source_date = str((raw_by_fund.get(fund_id) or {}).get('date') or '')[:10] or None
        rows.append((
            flow_date, fund_id, fund['category'], flow_rial,
            prior['units'] if prior else None, fund['units'], fund['nav'],
            previous_date, source_date, status, now,
        ))
    db.executemany('''
      INSERT INTO fund_daily_flows(
        flow_date, fund_id, category_key, flow_rial, units_start, units_end,
        nav_end, previous_observation_date, source_date, status, calculated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(flow_date, fund_id) DO UPDATE SET
        category_key=excluded.category_key, flow_rial=excluded.flow_rial,
        units_start=excluded.units_start, units_end=excluded.units_end,
        nav_end=excluded.nav_end, previous_observation_date=excluded.previous_observation_date,
        source_date=excluded.source_date, status=excluded.status,
        calculated_at=excluded.calculated_at
    ''', rows)
    master_rows = db.execute(
        "SELECT fund_id, fund_type FROM fund_master WHERE status='active'"
    ).fetchall()
    stored_by_fund = {row[1]: row for row in rows}
    coverage_rows = []
    for master in master_rows:
        stored = stored_by_fund.get(master['fund_id'])
        if stored:
            status = stored[9]
            has_flow = int(stored[3] is not None)
            category = stored[2]
        else:
            status = 'missing_source'
            has_flow = 0
            category = _category_key(master['fund_type'])
        coverage_rows.append((flow_date, master['fund_id'], category, has_flow, status, now))
    db.executemany('''
      INSERT INTO fund_daily_flow_coverage(
        flow_date, fund_id, category_key, has_flow, status, calculated_at
      ) VALUES(?,?,?,?,?,?)
      ON CONFLICT(flow_date, fund_id) DO UPDATE SET
        category_key=excluded.category_key, has_flow=excluded.has_flow,
        status=excluded.status, calculated_at=excluded.calculated_at
    ''', coverage_rows)

    db.execute('''
      INSERT INTO fund_daily_flow_runs(
        flow_date, source_snapshot_date, previous_snapshot_date,
        fund_count, changed_fund_count, status, calculated_at
      ) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(flow_date) DO UPDATE SET
        source_snapshot_date=excluded.source_snapshot_date,
        previous_snapshot_date=excluded.previous_snapshot_date,
        fund_count=excluded.fund_count,
        changed_fund_count=excluded.changed_fund_count,
        status=excluded.status, calculated_at=excluded.calculated_at
    ''', (flow_date, flow_date, previous_date, len(coverage_rows), changed, source_status, now))
    return {
        'date': flow_date, 'fundCount': len(coverage_rows),
        'observedFundCount': len(rows), 'changedFundCount': changed, 'status': source_status,
    }


def backfill_daily_flows(db, start_day, end_day):
    start = date.fromisoformat(start_day)
    query_start = (start - timedelta(days=14)).isoformat()
    snapshots = db.execute('''
      SELECT snapshot_date, items_json FROM fipiran_snapshots
      WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date
    ''', (query_start, end_day)).fetchall()
    unique_days = {}
    for row in snapshots:
        items = json.loads(row['items_json'])
        effective_day = snapshot_effective_date(items, row['snapshot_date'])
        unique_days[effective_day] = items

    previous_items = None
    previous_date = None
    results = []
    for effective_day, items in sorted(unique_days.items()):
        current_day = date.fromisoformat(effective_day)
        if previous_items is not None and start <= current_day <= date.fromisoformat(end_day):
            results.append(store_snapshot_pair(
                db, effective_day, items, previous_items, previous_date,
            ))
        previous_items = items
        previous_date = effective_day
    return results
