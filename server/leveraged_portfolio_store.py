#!/usr/bin/env python3
"""SQLite persistence and API shaping for leveraged-fund equity holdings."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from db import connect as database_connect, insert_returning_id


SCHEMA = '''
CREATE TABLE IF NOT EXISTS leveraged_portfolio_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fund_id TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  fund_name TEXT NOT NULL,
  requested_report_end_date TEXT NOT NULL,
  report_end_date TEXT,
  is_date_fallback INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  status_detail TEXT,
  holding_count INTEGER,
  stock_asset_pct REAL,
  source_url TEXT,
  tracing_no TEXT,
  publish_datetime TEXT,
  sha256 TEXT,
  payload_json TEXT NOT NULL,
  stored_at TEXT NOT NULL,
  UNIQUE(fund_id, requested_report_end_date)
);
CREATE INDEX IF NOT EXISTS leveraged_portfolio_requested_date_idx
  ON leveraged_portfolio_snapshots(requested_report_end_date DESC);
CREATE TABLE IF NOT EXISTS leveraged_portfolio_holdings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_id INTEGER NOT NULL REFERENCES leveraged_portfolio_snapshots(id) ON DELETE CASCADE,
  holding_name TEXT NOT NULL,
  holding_symbol TEXT,
  quantity REAL NOT NULL,
  market_price REAL,
  cost REAL,
  market_value REAL,
  asset_pct REAL,
  source_sheet TEXT,
  source_row INTEGER
);
CREATE INDEX IF NOT EXISTS leveraged_holdings_snapshot_pct_idx
  ON leveraged_portfolio_holdings(snapshot_id, asset_pct DESC);
'''


def ensure_schema(db) -> None:
    db.execute('PRAGMA foreign_keys=ON')
    db.executescript(SCHEMA)


def store_payload(db_path: str | Path, payload: dict[str, Any]) -> dict[str, int]:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    stored_at = datetime.now(timezone.utc).isoformat()
    inserted_funds = 0
    inserted_holdings = 0
    with database_connect(path) as db:
        ensure_schema(db)
        requested_dates = {
            str(row.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            for row in payload.get('results') or []
        } - {''}
        for requested_date in requested_dates:
            old_ids = [row[0] for row in db.execute(
                'SELECT id FROM leveraged_portfolio_snapshots WHERE requested_report_end_date=?',
                (requested_date,),
            )]
            if old_ids:
                placeholders = ','.join('?' for _ in old_ids)
                db.execute(f'DELETE FROM leveraged_portfolio_holdings WHERE snapshot_id IN ({placeholders})', old_ids)
            db.execute('DELETE FROM leveraged_portfolio_snapshots WHERE requested_report_end_date=?', (requested_date,))
        for result in payload.get('results') or []:
            fund_id = str(result.get('fundId') or '').strip()
            requested_date = str(result.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            if not fund_id or not requested_date:
                continue
            extracted = result.get('extracted') or {}
            snapshot_id = insert_returning_id(db, '''
              INSERT INTO leveraged_portfolio_snapshots (
                fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
                is_date_fallback, status, status_detail, holding_count, stock_asset_pct,
                source_url, tracing_no, publish_datetime, sha256, payload_json, stored_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                fund_id, str(result.get('symbol') or ''), str(result.get('fundName') or ''), requested_date,
                result.get('reportEndDate'), 1 if result.get('isDateFallback') else 0,
                str(result.get('status') or 'review'), result.get('statusDetail'),
                extracted.get('holdingCount'), extracted.get('stockAssetPct'), result.get('sourceUrl'),
                str(result.get('tracingNo') or ''), result.get('publishDateTime'), result.get('sha256'),
                json.dumps(result, ensure_ascii=False, separators=(',', ':')), stored_at,
            ))
            inserted_funds += 1
            for holding in extracted.get('holdings') or []:
                db.execute('''
                  INSERT INTO leveraged_portfolio_holdings (
                    snapshot_id, holding_name, holding_symbol, quantity, market_price,
                    cost, market_value, asset_pct, source_sheet, source_row
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ''', (
                    snapshot_id, str(holding.get('name') or holding.get('label') or ''), holding.get('symbol'),
                    holding.get('quantity'), holding.get('marketPrice'), holding.get('cost'),
                    holding.get('marketValue'), holding.get('assetPct'), holding.get('sheetName'), holding.get('row'),
                ))
                inserted_holdings += 1
    return {'storedFundCount': inserted_funds, 'storedHoldingCount': inserted_holdings}


def latest_payload(db) -> dict[str, Any] | None:
    ensure_schema(db)
    latest = db.execute('''
      SELECT requested_report_end_date, MAX(stored_at) AS stored_at
      FROM leveraged_portfolio_snapshots
      GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''').fetchone()
    if not latest:
        return None
    def shape_snapshot(snapshot) -> dict[str, Any]:
        holdings = db.execute('''
          SELECT holding_name, holding_symbol, quantity, market_price, market_value, asset_pct
          FROM leveraged_portfolio_holdings WHERE snapshot_id=?
          ORDER BY asset_pct IS NULL, asset_pct DESC, market_value DESC
        ''', (snapshot['id'],)).fetchall()
        return {
            'fundId': snapshot['fund_id'], 'symbol': snapshot['symbol'], 'fundName': snapshot['fund_name'],
            'requestedReportEndDate': snapshot['requested_report_end_date'], 'reportEndDate': snapshot['report_end_date'],
            'isDateFallback': bool(snapshot['is_date_fallback']), 'status': snapshot['status'],
            'statusDetail': snapshot['status_detail'], 'holdingCount': snapshot['holding_count'],
            'stockAssetPct': snapshot['stock_asset_pct'], 'sourceUrl': snapshot['source_url'],
            'holdings': [{
                'name': holding['holding_name'], 'symbol': holding['holding_symbol'],
                'quantity': holding['quantity'], 'marketPrice': holding['market_price'],
                'marketValue': holding['market_value'], 'assetPct': holding['asset_pct'],
            } for holding in holdings],
        }

    def rows_for(requested_date: str) -> list[dict[str, Any]]:
        snapshots = db.execute('''
      SELECT id, fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
             is_date_fallback, status, status_detail, holding_count, stock_asset_pct,
             source_url, stored_at
      FROM leveraged_portfolio_snapshots
      WHERE requested_report_end_date=? ORDER BY fund_name
        ''', (requested_date,)).fetchall()
        return [shape_snapshot(snapshot) for snapshot in snapshots]

    rows = rows_for(latest['requested_report_end_date'])
    previous = db.execute('''
      SELECT requested_report_end_date
      FROM leveraged_portfolio_snapshots
      WHERE requested_report_end_date < ?
      GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''', (latest['requested_report_end_date'],)).fetchone()
    previous_date = previous['requested_report_end_date'] if previous else None
    previous_distinct_rows = []
    for current in rows:
        if current['status'] != 'ok' or not current['reportEndDate']:
            continue
        prior = db.execute('''
          SELECT id, fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
                 is_date_fallback, status, status_detail, holding_count, stock_asset_pct,
                 source_url, stored_at
          FROM leveraged_portfolio_snapshots
          WHERE fund_id=? AND status='ok' AND report_end_date < ?
          ORDER BY report_end_date DESC, requested_report_end_date DESC LIMIT 1
        ''', (current['fundId'], current['reportEndDate'])).fetchone()
        if prior:
            previous_distinct_rows.append(shape_snapshot(prior))
    return {
        'requestedReportEndDate': latest['requested_report_end_date'], 'updatedAt': latest['stored_at'],
        'fundCount': len(rows), 'okCount': sum(row['status'] == 'ok' for row in rows),
        'reviewCount': sum(row['status'] != 'ok' for row in rows), 'rows': rows,
        'previousRequestedReportEndDate': previous_date,
        'previousRows': rows_for(previous_date) if previous_date else [],
        'previousDistinctRows': previous_distinct_rows,
    }
