#!/usr/bin/env python3
"""Historical persistence and API shaping for monthly silver-fund portfolios."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from db import connect as database_connect


SCHEMA = '''
CREATE TABLE IF NOT EXISTS silver_portfolio_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fund_id TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  fund_name TEXT NOT NULL,
  requested_report_end_date TEXT NOT NULL,
  report_end_date TEXT,
  is_date_fallback INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  status_detail TEXT,
  silver_bar_asset_pct REAL,
  source_url TEXT,
  payload_json TEXT NOT NULL,
  stored_at TEXT NOT NULL,
  UNIQUE(fund_id, symbol, requested_report_end_date)
);
CREATE INDEX IF NOT EXISTS silver_portfolio_requested_date_idx
  ON silver_portfolio_snapshots(requested_report_end_date DESC);
CREATE INDEX IF NOT EXISTS silver_portfolio_symbol_idx
  ON silver_portfolio_snapshots(symbol, requested_report_end_date DESC);
'''


def ensure_schema(db):
    db.executescript(SCHEMA)


def _silver_pct(result):
    value = ((result.get('extracted') or {}).get('silverBar') or {}).get('assetPct')
    return float(value) if isinstance(value, (int, float)) else None


def store_payload(db_path: str | Path, payload: dict, *, replace_snapshot: bool = True) -> dict[str, int]:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    stored_at = datetime.now(timezone.utc).isoformat()
    results = payload.get('results') or []
    with database_connect(path) as db:
        ensure_schema(db)
        requested_dates = {
            str(row.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            for row in results
        } - {''}
        if replace_snapshot:
            for requested_date in requested_dates:
                db.execute('DELETE FROM silver_portfolio_snapshots WHERE requested_report_end_date=?', (requested_date,))
        inserted = 0
        for row in results:
            fund_id = str(row.get('fundId') or '').strip()
            requested_date = str(row.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            if not fund_id or not requested_date:
                continue
            db.execute('''
              INSERT INTO silver_portfolio_snapshots (
                fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
                is_date_fallback, status, status_detail, silver_bar_asset_pct,
                source_url, payload_json, stored_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(fund_id, symbol, requested_report_end_date) DO UPDATE SET
                fund_name=excluded.fund_name, report_end_date=excluded.report_end_date,
                is_date_fallback=excluded.is_date_fallback, status=excluded.status,
                status_detail=excluded.status_detail, silver_bar_asset_pct=excluded.silver_bar_asset_pct,
                source_url=excluded.source_url, payload_json=excluded.payload_json,
                stored_at=excluded.stored_at
            ''', (
                fund_id, str(row.get('symbol') or ''), str(row.get('fundName') or ''),
                requested_date, row.get('reportEndDate'), 1 if row.get('isDateFallback') else 0,
                str(row.get('status') or 'review'), row.get('statusDetail'), _silver_pct(row),
                row.get('sourceUrl'), json.dumps(row, ensure_ascii=False, separators=(',', ':')), stored_at,
            ))
            inserted += 1
    return {'storedCount': inserted}


def latest_payload(db):
    ensure_schema(db)
    latest = db.execute('''
      SELECT requested_report_end_date, MAX(stored_at) AS stored_at
      FROM silver_portfolio_snapshots
      GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''').fetchone()
    if not latest:
        return None

    def rows_for(requested_date):
        if not requested_date:
            return []
        rows = db.execute('''
          SELECT fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
                 is_date_fallback, status, status_detail, silver_bar_asset_pct, source_url
          FROM silver_portfolio_snapshots WHERE requested_report_end_date=?
          ORDER BY fund_name
        ''', (requested_date,)).fetchall()
        return [{
            'fundId': row['fund_id'], 'symbol': row['symbol'], 'fundName': row['fund_name'],
            'requestedReportEndDate': row['requested_report_end_date'],
            'reportEndDate': row['report_end_date'], 'isDateFallback': bool(row['is_date_fallback']),
            'status': row['status'], 'statusDetail': row['status_detail'],
            'silverBarAssetPct': row['silver_bar_asset_pct'], 'sourceUrl': row['source_url'],
        } for row in rows]

    shaped = rows_for(latest['requested_report_end_date'])
    for row in shaped:
        if row['status'] == 'ok' and row['silverBarAssetPct'] is not None:
            continue
        fallback = db.execute('''
          SELECT requested_report_end_date, report_end_date, silver_bar_asset_pct, source_url
          FROM silver_portfolio_snapshots
          WHERE requested_report_end_date < ? AND status='ok' AND silver_bar_asset_pct IS NOT NULL
            AND fund_id=? AND symbol=?
          ORDER BY requested_report_end_date DESC, stored_at DESC LIMIT 1
        ''', (latest['requested_report_end_date'], row['fundId'], row['symbol'])).fetchone()
        if fallback:
            row.update({
                'reportEndDate': fallback['report_end_date'], 'isDateFallback': True, 'status': 'ok',
                'statusDetail': f"گزارش جدید قابل استفاده نیست؛ ترکیب دارایی از گزارش {fallback['report_end_date']} حفظ شد",
                'silverBarAssetPct': fallback['silver_bar_asset_pct'], 'sourceUrl': fallback['source_url'],
                'allocationSourceRequestedDate': fallback['requested_report_end_date'],
                'isHistoricalFallback': True,
            })
    previous = db.execute('''
      SELECT requested_report_end_date FROM silver_portfolio_snapshots
      WHERE requested_report_end_date < ? GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''', (latest['requested_report_end_date'],)).fetchone()
    previous_date = previous['requested_report_end_date'] if previous else None
    return {
        'requestedReportEndDate': latest['requested_report_end_date'], 'updatedAt': latest['stored_at'],
        'fundCount': len(shaped), 'okCount': sum(row['status'] == 'ok' for row in shaped),
        'reviewCount': sum(row['status'] != 'ok' for row in shaped), 'rows': shaped,
        'previousRequestedReportEndDate': previous_date, 'previousRows': rows_for(previous_date),
    }
