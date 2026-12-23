#!/usr/bin/env python3
"""SQLite persistence and API shaping for monthly gold-fund portfolios."""

from __future__ import annotations

import json
import re
from urllib.parse import urlsplit
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from db import connect as database_connect


SCHEMA = '''
CREATE TABLE IF NOT EXISTS gold_portfolio_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fund_id TEXT NOT NULL,
  symbol TEXT NOT NULL DEFAULT '',
  fund_name TEXT NOT NULL,
  requested_report_end_date TEXT NOT NULL,
  report_end_date TEXT,
  is_date_fallback INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  status_detail TEXT,
  gold_bar_asset_pct REAL,
  gold_coin_asset_pct REAL,
  source_url TEXT,
  attachment_page_url TEXT,
  tracing_no TEXT,
  publish_datetime TEXT,
  sha256 TEXT,
  payload_json TEXT NOT NULL,
  stored_at TEXT NOT NULL,
  UNIQUE(fund_id, symbol, fund_name, requested_report_end_date)
);
CREATE INDEX IF NOT EXISTS gold_portfolio_requested_date_idx
  ON gold_portfolio_snapshots(requested_report_end_date DESC);
CREATE INDEX IF NOT EXISTS gold_portfolio_symbol_idx
  ON gold_portfolio_snapshots(symbol, requested_report_end_date DESC);
'''


def ensure_schema(db) -> None:
    db.executescript(SCHEMA)


def _asset_pct(result: dict[str, Any], key: str) -> float | None:
    value = ((result.get('extracted') or {}).get(key) or {}).get('assetPct')
    return float(value) if isinstance(value, (int, float)) else None


def store_payload(db_path: str | Path, payload: dict[str, Any]) -> dict[str, int]:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    stored_at = datetime.now(timezone.utc).isoformat()
    inserted = 0
    with database_connect(path) as db:
        ensure_schema(db)
        requested_dates = {
            str(result.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            for result in payload.get('results') or []
        }
        for requested_date in requested_dates - {''}:
            # A monthly payload is a complete snapshot.  Replacing that month
            # prevents renamed funds or corrected identities from leaving a
            # stale row that can shadow the current allocation in the API.
            db.execute(
                'DELETE FROM gold_portfolio_snapshots WHERE requested_report_end_date=?',
                (requested_date,),
            )
        for result in payload.get('results') or []:
            fund_id = str(result.get('fundId') or '').strip()
            requested_date = str(result.get('requestedReportEndDate') or payload.get('reportEndDate') or '').strip()
            if not fund_id or not requested_date:
                continue
            db.execute('''
              INSERT INTO gold_portfolio_snapshots (
                fund_id, symbol, fund_name, requested_report_end_date,
                report_end_date, is_date_fallback, status, status_detail,
                gold_bar_asset_pct, gold_coin_asset_pct, source_url,
                attachment_page_url, tracing_no, publish_datetime, sha256,
                payload_json, stored_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(fund_id, symbol, fund_name, requested_report_end_date) DO UPDATE SET
                symbol=excluded.symbol,
                fund_name=excluded.fund_name,
                report_end_date=excluded.report_end_date,
                is_date_fallback=excluded.is_date_fallback,
                status=excluded.status,
                status_detail=excluded.status_detail,
                gold_bar_asset_pct=excluded.gold_bar_asset_pct,
                gold_coin_asset_pct=excluded.gold_coin_asset_pct,
                source_url=excluded.source_url,
                attachment_page_url=excluded.attachment_page_url,
                tracing_no=excluded.tracing_no,
                publish_datetime=excluded.publish_datetime,
                sha256=excluded.sha256,
                payload_json=excluded.payload_json,
                stored_at=excluded.stored_at
            ''', (
                fund_id,
                str(result.get('symbol') or ''),
                str(result.get('fundName') or ''),
                requested_date,
                result.get('reportEndDate'),
                1 if result.get('isDateFallback') else 0,
                str(result.get('status') or 'review'),
                result.get('statusDetail'),
                _asset_pct(result, 'goldBar'),
                _asset_pct(result, 'goldCoin'),
                result.get('sourceUrl'),
                result.get('attachmentPageUrl'),
                str(result.get('tracingNo') or ''),
                result.get('publishDateTime'),
                result.get('sha256'),
                json.dumps(result, ensure_ascii=False, separators=(',', ':')),
                stored_at,
            ))
            inserted += 1
    return {'storedCount': inserted}


def _collapse_exact_unlabeled_aliases(rows):
    # Only when the published portfolio, fund name, source and report dates match.
    # Missing reports and identities with different non-empty symbols remain separate.
    fields = ('fundId', 'fundName', 'requestedReportEndDate', 'reportEndDate',
              'isDateFallback', 'status', 'statusDetail', 'goldBarAssetPct',
              'goldCoinAssetPct', 'sourceUrl', 'allocationSourceRequestedDate',
              'isHistoricalFallback')
    def fingerprint(row):
        return tuple(row.get(k) for k in fields)
    identified = {fingerprint(r) for r in rows if r.get('symbol') and r.get('sourceUrl')
                  and r.get('reportEndDate') and r.get('status') == 'ok'}
    return [r for r in rows if r.get('symbol') or fingerprint(r) not in identified]


def direct_asset_absent(payload_json: str, key: str) -> bool:
    # Only a successful parsed workbook with an explicit absent direct line
    # distinguishes zero exposure from a present line whose weight is missing.
    try:
        result = json.loads(payload_json)
        if result.get('status') != 'ok' or not re.fullmatch(r'14\d{2}/\d{2}/\d{2}', str(result.get('reportEndDate') or '')):
            return False
        source = urlsplit(str(result.get('sourceUrl') or ''))
        if source.scheme != 'https' or source.hostname not in ('codal.ir','www.codal.ir'):
            return False
        extracted = result.get('extracted') or {}
        if extracted.get('status') != 'ok' or not extracted.get('sheetName'):
            return False
        return extracted.get(key, {}).get('rowFound') is False
    except (AttributeError, TypeError, ValueError):
        return False


def latest_payload(db) -> dict[str, Any] | None:
    ensure_schema(db)
    latest = db.execute('''
      SELECT requested_report_end_date, MAX(stored_at) AS stored_at
      FROM gold_portfolio_snapshots
      GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''').fetchone()
    if not latest:
        return None
    def rows_for(requested_date: str) -> list[dict[str, Any]]:
        rows = db.execute('''
      SELECT fund_id, symbol, fund_name, requested_report_end_date,
             report_end_date, is_date_fallback, status, status_detail,
             gold_bar_asset_pct, gold_coin_asset_pct, source_url, stored_at, payload_json
      FROM gold_portfolio_snapshots
      WHERE requested_report_end_date=?
      ORDER BY fund_name
        ''', (requested_date,)).fetchall()
        shaped = [{
                'fundId': row['fund_id'],
                'symbol': row['symbol'],
                'fundName': row['fund_name'],
                'requestedReportEndDate': row['requested_report_end_date'],
                'reportEndDate': row['report_end_date'],
                'isDateFallback': bool(row['is_date_fallback']),
                'status': row['status'],
                'statusDetail': row['status_detail'],
                'goldBarAssetPct': row['gold_bar_asset_pct'],
                'goldCoinAssetPct': row['gold_coin_asset_pct'],
                'goldBarDirectAssetAbsent': direct_asset_absent(row['payload_json'], 'goldBar'),
                'goldCoinDirectAssetAbsent': direct_asset_absent(row['payload_json'], 'goldCoin'),
                'sourceUrl': row['source_url'],
            } for row in rows]
        return shaped

    shaped = rows_for(latest['requested_report_end_date'])
    # A late/missing Codal report must not erase a previously valid allocation.
    # Keep the latest requested month visible, but fill only the allocation fields
    # from the newest older usable report for that exact fund identity.
    for row in shaped:
        if row['status'] == 'ok' and (row['goldBarAssetPct'] is not None or row['goldCoinAssetPct'] is not None):
            continue
        fallback = db.execute('''
          SELECT requested_report_end_date, report_end_date,
                 gold_bar_asset_pct, gold_coin_asset_pct, source_url, payload_json
          FROM gold_portfolio_snapshots
          WHERE requested_report_end_date < ? AND status='ok'
            AND (gold_bar_asset_pct IS NOT NULL OR gold_coin_asset_pct IS NOT NULL)
            AND fund_id=? AND (symbol=? OR (?='' AND fund_name=?))
          ORDER BY requested_report_end_date DESC, stored_at DESC LIMIT 1
        ''', (
            latest['requested_report_end_date'], row['fundId'], row['symbol'],
            row['symbol'], row['fundName'],
        )).fetchone()
        if fallback:
            row.update({
                'reportEndDate': fallback['report_end_date'],
                'isDateFallback': True,
                'status': 'ok',
                'statusDetail': f"گزارش جدید هنوز قابل استفاده نیست؛ ترکیب دارایی از گزارش {fallback['report_end_date']} حفظ شد",
                'goldBarAssetPct': fallback['gold_bar_asset_pct'],
                'goldCoinAssetPct': fallback['gold_coin_asset_pct'],
                'goldBarDirectAssetAbsent': direct_asset_absent(fallback['payload_json'], 'goldBar'),
                'goldCoinDirectAssetAbsent': direct_asset_absent(fallback['payload_json'], 'goldCoin'),
                'sourceUrl': fallback['source_url'],
                'allocationSourceRequestedDate': fallback['requested_report_end_date'],
                'isHistoricalFallback': True,
            })
    shaped = _collapse_exact_unlabeled_aliases(shaped)
    previous = db.execute('''
      SELECT requested_report_end_date
      FROM gold_portfolio_snapshots
      WHERE requested_report_end_date < ?
      GROUP BY requested_report_end_date
      ORDER BY requested_report_end_date DESC LIMIT 1
    ''', (latest['requested_report_end_date'],)).fetchone()
    previous_date = previous['requested_report_end_date'] if previous else None
    return {
        'requestedReportEndDate': latest['requested_report_end_date'],
        'updatedAt': latest['stored_at'],
        'fundCount': len(shaped),
        'okCount': sum(row['status'] == 'ok' for row in shaped),
        'reviewCount': sum(row['status'] != 'ok' for row in shaped),
        'rows': shaped,
        'previousRequestedReportEndDate': previous_date,
        'previousRows': _collapse_exact_unlabeled_aliases(rows_for(previous_date)) if previous_date else [],
    }
