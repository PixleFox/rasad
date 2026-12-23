#!/usr/bin/env python3
"""Server-side, persisted gateway for whitelisted TSETMC reads."""

import json
import math
import re
import ssl
import threading
import urllib.request
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http_transfer import read_json_response


BASE_URL = 'https://cdn.tsetmc.com/api/'
ALLOWED = re.compile(
    r'^(?:Instrument/GetInstrumentInfo/\d+|Fund/GetETFByInsCode/\d+|'
    r'ClosingPrice/GetClosingPriceDailyList/\d+/\d+|ClosingPrice/GetClosingPriceInfo/\d+|'
    r'ClientType/GetClientType/\d+/1/0|ClientType/GetClientTypeHistory/\d+|BestLimits/\d+|'
    r'Shareholder/GetInstrumentShareHolderLast/\d+|Trade/GetTrade/\d+|'
    r'Trade/GetTradeIntraDay/\d+|Instrument/GetInstrumentOptionMarketWatch/[12])$'
)
SCHEMA_READY = False
SCHEMA_LOCK = threading.Lock()
LOCAL_REFRESH_LOCKS = tuple(threading.Lock() for _ in range(256))
LIVE_PATHS = (
    'Instrument/GetInstrumentInfo/',
    'Fund/GetETFByInsCode/',
    'ClosingPrice/GetClosingPriceInfo/',
)


def ensure_schema(db):
    global SCHEMA_READY
    if SCHEMA_READY:
        return
    with SCHEMA_LOCK:
        if SCHEMA_READY:
            return
        db.executescript('''
      CREATE TABLE IF NOT EXISTS source_http_cache (
        source_key TEXT NOT NULL,
        request_path TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY(source_key, request_path)
      );
      CREATE INDEX IF NOT EXISTS source_http_cache_expires_idx
        ON source_http_cache(source_key, expires_at);
        ''')
        SCHEMA_READY = True


@contextmanager
def refresh_lock(db, path):
    if getattr(db, 'is_postgres', False):
        db.execute("SELECT pg_advisory_lock(hashtextextended(?, 0))", ('rasad:tsetmc:' + path,))
        try:
            yield
        finally:
            db.execute("SELECT pg_advisory_unlock(hashtextextended(?, 0))", ('rasad:tsetmc:' + path,))
    else:
        with LOCAL_REFRESH_LOCKS[hash(path) % len(LOCAL_REFRESH_LOCKS)]:
            yield


def cached_response(db, path):
    return db.execute("""
      SELECT payload_json,fetched_at,expires_at FROM source_http_cache
      WHERE source_key='tsetmc' AND request_path=?
    """, (path,)).fetchone()


def is_fresh(cached, now, ttl_seconds):
    return cached and (
        datetime.fromisoformat(cached['expires_at']) > now
        and datetime.fromisoformat(cached['fetched_at']) + timedelta(seconds=ttl_seconds) > now
    )


def get_tsetmc_json(db, path, ttl_seconds=None, *, instrument_reuse_seconds=None):
    path = path.strip('/')
    if not ALLOWED.fullmatch(path):
        raise ValueError('unsupported TSETMC path')
    ensure_schema(db)
    public_ttl = 30 if path.startswith(LIVE_PATHS) else 15
    max_age = public_ttl if ttl_seconds is None else min(ttl_seconds, public_ttl)
    if instrument_reuse_seconds is not None and (
        not path.startswith('Instrument/GetInstrumentInfo/')
        or not 30 <= instrument_reuse_seconds <= 60
    ):
        raise ValueError('metadata reuse is only supported for instrument info, up to 60 seconds')

    def usable(cached, now):
        if instrument_reuse_seconds is None:
            return is_fresh(cached, now, max_age)
        # Use the observation's fetch time, not its short public cache expiry.
        # A failed refresh retains its true fetch timestamp and won't extend reuse.
        return cached and (
            datetime.fromisoformat(cached['fetched_at']) + timedelta(seconds=instrument_reuse_seconds) > now
        )

    cached = cached_response(db, path)
    if usable(cached, datetime.now(timezone.utc)):
        return json.loads(cached['payload_json']), cached['fetched_at'], 'fresh-cache'
    with refresh_lock(db, path):
        # Another worker (including the API or scheduled job) may have refreshed it.
        cached = cached_response(db, path)
        now = datetime.now(timezone.utc)
        if usable(cached, now):
            return json.loads(cached['payload_json']), cached['fetched_at'], 'fresh-cache'
        return refresh_from_upstream(db, path, cached, now, public_ttl)


def validate_live_quote_payload(path, payload):
    # A valid HTTP status can carry an empty or incomplete TSETMC response.
    # Never overwrite last-known-good price/NAV observations with that object.
    if path.startswith('ClosingPrice/GetClosingPriceInfo/'):
        field, dates, values = 'closingPriceInfo', ('finalLastDate', 'dEven'), ('pDrCotVal', 'pClosing')
    elif path.startswith('Fund/GetETFByInsCode/'):
        field, dates, values = 'etf', ('deven', 'dEven'), ('pRedTran',)
    else:
        return
    item = payload.get(field) if isinstance(payload, dict) else None
    if not isinstance(item, dict):
        raise ValueError(f'incomplete TSETMC payload for {field}')

    def day(value):
        try:
            raw = str(value or '')
            datetime.strptime(raw, '%Y%m%d')
            return bool(re.fullmatch(r'20\d{6}', raw))
        except (ValueError, TypeError):
            return False

    def positive(value):
        try:
            n = float(value)
            return not isinstance(value, bool) and math.isfinite(n) and n > 0
        except (ValueError, TypeError):
            return False

    if not any(day(item.get(k)) for k in dates) or not any(positive(item.get(k)) for k in values):
        raise ValueError(f'incomplete TSETMC quote values for {field}')
    if field == 'etf' and str(item.get('insCode') or '') not in ('', path.rsplit('/', 1)[-1]):
        raise ValueError('ETF quote identity mismatch')


def refresh_from_upstream(db, path, cached, now, ttl_seconds):
    request = urllib.request.Request(
        BASE_URL + path,
        headers={'User-Agent': 'Rasad/1.0 (+https://ra100.ir)', 'Accept': 'application/json', 'Accept-Encoding': 'gzip', 'Referer': 'https://www.tsetmc.com/'},
    )
    try:
        with urllib.request.urlopen(request, timeout=10, context=ssl.create_default_context()) as response:
            payload = read_json_response(response)
        validate_live_quote_payload(path, payload)
        fetched_at = now.isoformat()
        expires_at = (now + timedelta(seconds=ttl_seconds)).isoformat()
        db.execute('''
          INSERT INTO source_http_cache(source_key,request_path,payload_json,fetched_at,expires_at)
          VALUES('tsetmc',?,?,?,?)
          ON CONFLICT(source_key,request_path) DO UPDATE SET
            payload_json=excluded.payload_json,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at
        ''', (path, json.dumps(payload, ensure_ascii=False, separators=(',', ':')), fetched_at, expires_at))
        db.commit()
        return payload, fetched_at, 'upstream'
    except Exception:
        if cached:
            prior = json.loads(cached['payload_json'])
            validate_live_quote_payload(path, prior)
            return prior, cached['fetched_at'], 'stale-cache'
        raise
