#!/usr/bin/env python3
"""Durable new-fund detection events backed by the permanent fund catalog."""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo


TEHRAN = ZoneInfo('Asia/Tehran')
TYPE_LABELS = {
    4: 'درآمد ثابت', 5: 'کالایی', 6: 'سهامی', 7: 'مختلط', 11: 'بازارگردانی',
    12: 'جسورانه', 13: 'پروژه', 16: 'خصوصی', 18: 'املاک', 21: 'بخشی',
    22: 'اهرمی', 23: 'شاخصی', 24: 'تضمین اصل سرمایه', 25: 'بازنشستگی',
}


def _day(value):
    try:
        return date.fromisoformat(str(value or '')[:10])
    except ValueError:
        return None


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS new_fund_events (
        fund_id TEXT PRIMARY KEY,
        event_date TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('confirmed','pending')),
        basis TEXT NOT NULL,
        detected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS new_fund_events_date_status_idx
        ON new_fund_events(event_date DESC, status);
    ''')


def sync_new_fund_events(db, today=None, confirmed_window_days=90):
    ensure_schema(db)
    today = today or datetime.now(TEHRAN).date()
    now = datetime.now(timezone.utc).isoformat()
    # Newness is defined only by the official initiation date.
    db.execute("DELETE FROM new_fund_events WHERE status != 'confirmed' OR basis != 'official_initiation'")
    funds = db.execute('''
      SELECT fund_id, canonical_name, fund_type, initiation_date, first_seen
      FROM fund_master WHERE status='active'
    ''').fetchall()
    counts = {'confirmed': 0}
    for fund in funds:
        if fund['fund_type'] == 17 or 'نیکوکاری' in str(fund['canonical_name'] or ''):
            continue
        initiated = _day(fund['initiation_date'])
        if not initiated or not (today - timedelta(days=confirmed_window_days) <= initiated <= today):
            continue
        event_date = initiated
        status = 'confirmed'
        basis = 'official_initiation'
        existing = db.execute('SELECT status, detected_at FROM new_fund_events WHERE fund_id=?', (fund['fund_id'],)).fetchone()
        detected_at = existing['detected_at'] if existing else now
        db.execute('''
          INSERT INTO new_fund_events(fund_id,event_date,status,basis,detected_at,updated_at)
          VALUES(?,?,?,?,?,?)
          ON CONFLICT(fund_id) DO UPDATE SET
            event_date=excluded.event_date, status=excluded.status,
            basis=excluded.basis, updated_at=excluded.updated_at
        ''', (fund['fund_id'], event_date.isoformat(), status, basis, detected_at, now))
        counts[status] += 1
    return counts


def read_new_fund_events(db, days=45, today=None):
    ensure_schema(db)
    today = today or datetime.now(TEHRAN).date()
    start = (today - timedelta(days=max(1, min(days, 180)))).isoformat()
    rows = db.execute('''
      SELECT e.fund_id, e.event_date, e.status, e.basis, e.detected_at,
             f.canonical_name, f.symbol, f.manager, f.fund_type,
             f.trade_method, f.reg_no, f.ins_code
      FROM new_fund_events e JOIN fund_master f ON f.fund_id=e.fund_id
      WHERE f.status='active' AND e.status='confirmed'
        AND e.basis='official_initiation' AND e.event_date BETWEEN ? AND ?
      ORDER BY e.event_date DESC, f.canonical_name
    ''', (start, today.isoformat())).fetchall()
    return [{
        'fundId': row['fund_id'], 'eventDate': row['event_date'],
        'status': row['status'], 'basis': row['basis'],
        'detectedAt': row['detected_at'], 'name': row['canonical_name'],
        'symbol': row['symbol'], 'manager': row['manager'],
        'type': row['fund_type'], 'typeLabel': TYPE_LABELS.get(row['fund_type'], 'سایر'),
        'tradeMethod': row['trade_method'], 'regNo': row['reg_no'], 'insCode': row['ins_code'],
    } for row in rows]
