#!/usr/bin/env python3
"""Operational state, freshness contracts and end-to-end pipeline health."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from db import connect


CONTRACTS = (
    ('fund_identity', 'هویت صندوق', 'fund_master', 'tsetmc+fipiran', 36, 90),
    ('tsetmc_market', 'داده بازار صندوق', 'fund_tsetmc_daily', 'tsetmc', 36, 90),
    ('fipiran_snapshot', 'NAV و داده تاریخی صندوق', 'fipiran_snapshots', 'fipiran', 18, 80),
    ('fund_daily_flows', 'ورود و خروج پول', 'fund_daily_flows', 'fipiran-derived', 72, 90),
    ('exchange_rates', 'نرخ ارز و طلا', 'exchange_rates', 'brsapi', 2, 100),
    ('market_benchmarks', 'شاخص‌های بازار', 'market_benchmark_snapshots', 'brsapi+tsetmc', 72, 100),
    ('inflation', 'تورم', 'inflation_rates', 'cbi', 1080, 100),
    ('new_funds', 'صندوق‌های تازه‌تأسیس', 'new_fund_events', 'official-initiation-date', 36, 95),
    ('ime_gold', 'ابزارهای طلای بورس کالا', 'ime_gold_prices', 'ime', 2, 100),
    ('gold_portfolios', 'پرتفوی صندوق‌های طلا', 'gold_portfolio_snapshots', 'codal', 1080, 80),
    ('leveraged_portfolios', 'پرتفوی صندوق‌های اهرمی', 'leveraged_portfolio_snapshots', 'codal', 1080, 80),
)


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS data_contracts (
        dataset_key TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        storage_table TEXT NOT NULL,
        source_policy TEXT NOT NULL,
        max_age_hours REAL NOT NULL,
        min_coverage_pct REAL NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS data_job_runs (
        run_id TEXT PRIMARY KEY,
        job_key TEXT NOT NULL,
        dataset_key TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL,
        exit_code INTEGER,
        coverage_pct REAL,
        effective_date TEXT,
        details_json TEXT
      );
      CREATE INDEX IF NOT EXISTS data_job_runs_job_started_idx
        ON data_job_runs(job_key, started_at DESC);
      CREATE TABLE IF NOT EXISTS dataset_state (
        dataset_key TEXT PRIMARY KEY,
        last_attempt_at TEXT NOT NULL,
        last_success_at TEXT,
        effective_date TEXT,
        coverage_pct REAL,
        status TEXT NOT NULL,
        last_run_id TEXT NOT NULL,
        details_json TEXT
      );
    ''')
    now = datetime.now(timezone.utc).isoformat()
    db.executemany('''
      INSERT INTO data_contracts(
        dataset_key,title,storage_table,source_policy,max_age_hours,min_coverage_pct,updated_at
      ) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(dataset_key) DO UPDATE SET
        title=excluded.title, storage_table=excluded.storage_table,
        source_policy=excluded.source_policy, max_age_hours=excluded.max_age_hours,
        min_coverage_pct=excluded.min_coverage_pct, updated_at=excluded.updated_at
    ''', [(*contract, now) for contract in CONTRACTS])


def record_start(run_id, job_key, dataset_key):
    now = datetime.now(timezone.utc).isoformat()
    with connect() as db:
        ensure_schema(db)
        db.execute('''
          INSERT INTO data_job_runs(run_id,job_key,dataset_key,started_at,status)
          VALUES(?,?,?,?,?)
        ''', (run_id, job_key, dataset_key, now, 'running'))
        db.execute('''
          INSERT INTO dataset_state(dataset_key,last_attempt_at,status,last_run_id)
          VALUES(?,?,?,?)
          ON CONFLICT(dataset_key) DO UPDATE SET
            last_attempt_at=excluded.last_attempt_at,status=excluded.status,last_run_id=excluded.last_run_id
        ''', (dataset_key, now, 'running', run_id))


def record_finish(run_id, job_key, dataset_key, status, exit_code, details=None, effective_date=None, coverage_pct=None):
    now = datetime.now(timezone.utc).isoformat()
    details_json = json.dumps(details or {}, ensure_ascii=False, separators=(',', ':'))
    with connect() as db:
        ensure_schema(db)
        db.execute('''
          UPDATE data_job_runs SET finished_at=?,status=?,exit_code=?,coverage_pct=?,effective_date=?,details_json=?
          WHERE run_id=?
        ''', (now, status, exit_code, coverage_pct, effective_date, details_json, run_id))
        if status == 'success':
            db.execute('''
              UPDATE dataset_state SET last_attempt_at=?,last_success_at=?,
                effective_date=COALESCE(?,effective_date),coverage_pct=COALESCE(?,coverage_pct),
                status=?,last_run_id=?,details_json=? WHERE dataset_key=?
            ''', (now, now, effective_date, coverage_pct, status, run_id, details_json, dataset_key))
        else:
            db.execute('''
              UPDATE dataset_state SET last_attempt_at=?,status=?,last_run_id=?,details_json=? WHERE dataset_key=?
            ''', (now, status, run_id, details_json, dataset_key))


def health_payload(db):
    ensure_schema(db)
    now = datetime.now(timezone.utc)
    rows = db.execute('''
      SELECT c.*,s.last_attempt_at,s.last_success_at,s.effective_date,s.coverage_pct,
             s.status,s.last_run_id,s.details_json
      FROM data_contracts c LEFT JOIN dataset_state s ON s.dataset_key=c.dataset_key
      ORDER BY c.dataset_key
    ''').fetchall()
    datasets = []
    for row in rows:
        item = dict(row)
        success = item.get('last_success_at')
        age_hours = None
        if success:
            age_hours = (now - datetime.fromisoformat(success.replace('Z', '+00:00'))).total_seconds() / 3600
        coverage = item.get('coverage_pct')
        item['ageHours'] = round(age_hours, 2) if age_hours is not None else None
        item['fresh'] = age_hours is not None and age_hours <= float(item['max_age_hours'])
        item['coverageValid'] = coverage is None or float(coverage) >= float(item['min_coverage_pct'])
        item['healthy'] = item['fresh'] and item['coverageValid'] and item.get('status') == 'success'
        item['details'] = json.loads(item.pop('details_json') or '{}')
        datasets.append(item)
    unhealthy = [item['dataset_key'] for item in datasets if not item['healthy']]
    return {
        'status': 'healthy' if not unhealthy else 'degraded',
        'checkedAt': now.isoformat(),
        'unhealthyDatasets': unhealthy,
        'datasets': datasets,
    }
