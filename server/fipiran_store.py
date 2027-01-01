#!/usr/bin/env python3
"""Persistent Fipiran snapshot cache shared by the API and scheduled jobs."""

import json
import hashlib
import os
import re
import ssl
import threading
import time
import calendar
import urllib.request
from concurrent.futures import Future, ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from db import connect as database_connect
from http_transfer import read_json_response

from fund_master_store import (
    catalog_health,
    ensure_schema as ensure_fund_master_schema,
    identity_map as fund_master_identity_map,
    read_catalog as read_fund_master_catalog,
    resolve_from_map as resolve_master_fund_id,
    reconcile_shared_class,
    sync_items as sync_fund_master_items,
)
from tsetmc_fund_store import (
    ensure_schema as ensure_tsetmc_fund_schema,
    health as tsetmc_fund_health,
    observations_for_date as tsetmc_observations_for_date,
    overlay_tsetmc,
    aum_day,
)

DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
BASE_URL = 'https://www.fipiran.com/services/fund/fundcompare/'
TSETMC_INSTRUMENT_URL = 'https://cdn.tsetmc.com/api/Instrument/GetInstrumentInfo/{}'
SSL_CONTEXT = ssl._create_unverified_context()
USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'
_fetch_locks = {}
_fetch_locks_guard = threading.Lock()
_tsetmc_instrument_cache = {}
_tsetmc_instrument_cache_lock = threading.Lock()
TEHRAN = ZoneInfo('Asia/Tehran')
COMPARE_SCHEMA_VERSION = 'quality-contract-v3-unit-actions'
SCHEMA_READY = False
SCHEMA_LOCK = threading.Lock()
LIVE_OVERLAY_LOCK = threading.Lock()
LIVE_OVERLAY_PENDING = {}


def normalize_persian_text(value):
    return re.sub(
        r'\s+',
        ' ',
        str(value or '')
        .replace('ي', 'ی')
        .replace('ى', 'ی')
        .replace('ك', 'ک')
        .replace('\u200c', ' '),
    ).strip()


def suspicious_fund_name(item):
    name = normalize_persian_text(item.get('name'))
    symbol = normalize_persian_text(item.get('smallSymbolName') or item.get('symbol'))
    return not name or len(name) <= 3 or bool(symbol and name == symbol)


def humanize_tsetmc_name(value):
    name = normalize_persian_text(value)
    name = re.sub(r'^ص\.?\s*س\.?\s*', 'صندوق سرمایه گذاری ', name)
    name = re.sub(r'^صندوق\s+س\.?\s*', 'صندوق سرمایه گذاری ', name)
    name = name.replace('درآمدثابت', 'درآمد ثابت')
    name = re.sub(r'\s*-\s*(?:ثابت|سهام|م|د|ب)\s*$', '', name)
    return normalize_persian_text(name)


def has_market_identity(item):
    return bool(
        str(item.get('insCode') or '').strip()
        and normalize_persian_text(item.get('smallSymbolName') or item.get('symbol'))
    )


def is_incomplete_tradable_alias(item, complete_reg_nos):
    reg_no = str(item.get('regNo') or '').strip()
    return bool(
        reg_no
        and item.get('typeOfInvest') == 'Negotiable'
        and not has_market_identity(item)
        and reg_no in complete_reg_nos
    )


def drop_incomplete_tradable_aliases(items):
    """Drop identity-less aliases only when the same regNo has a market identity."""
    complete_reg_nos = {
        str(item.get('regNo') or '').strip()
        for item in items
        if item.get('typeOfInvest') == 'Negotiable' and has_market_identity(item)
    }
    return [item for item in items if not is_incomplete_tradable_alias(item, complete_reg_nos)]


def fetch_tsetmc_instrument(ins_code):
    ins_code = str(ins_code or '').strip()
    if not ins_code:
        return None
    with _tsetmc_instrument_cache_lock:
        if ins_code in _tsetmc_instrument_cache:
            return _tsetmc_instrument_cache[ins_code]
    request = urllib.request.Request(
        TSETMC_INSTRUMENT_URL.format(ins_code),
        headers={
            'User-Agent': 'Mozilla/5.0',
            'Accept': 'application/json',
            'Accept-Encoding': 'gzip',
            'Referer': 'https://www.tsetmc.com/',
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=10, context=SSL_CONTEXT) as response:
            info = (read_json_response(response) or {}).get('instrumentInfo')
    except Exception:
        info = None
    with _tsetmc_instrument_cache_lock:
        _tsetmc_instrument_cache[ins_code] = info
    return info


def reconcile_snapshot_items(items):
    """Deduplicate corrupt Fipiran identities and repair unusable ETF names."""
    items = drop_incomplete_tradable_aliases([item for item in map(reconcile_shared_class,items) if not item.get("_rasadSourceQuarantine")])
    groups = {}
    order = []
    unkeyed = []
    for item in items:
        identity_key = fund_identity_key(item)
        if not identity_key:
            unkeyed.append(item)
            continue
        if identity_key not in groups:
            groups[identity_key] = []
            order.append(identity_key)
        groups[identity_key].append(item)

    needs_info = {
        str(group[0].get('insCode') or '').strip()
        for group in groups.values()
        if group[0].get('insCode') and (len(group) > 1 or any(suspicious_fund_name(item) for item in group))
    }
    instrument_info = {}
    if needs_info:
        with ThreadPoolExecutor(max_workers=min(6, len(needs_info))) as pool:
            futures = {pool.submit(fetch_tsetmc_instrument, ins_code): ins_code for ins_code in needs_info}
            for future in as_completed(futures):
                instrument_info[futures[future]] = future.result()

    reconciled = []
    for identity_key in order:
        group = groups[identity_key]
        ins_code = str(group[0].get('insCode') or '').strip()
        info = instrument_info.get(ins_code)
        issued_units = float((info or {}).get('etfIssuedUnit') or 0)

        if issued_units > 0:
            selected = min(
                group,
                key=lambda item: abs(float(item.get('investedUnits') or 0) - issued_units),
            )
        else:
            selected = group[0]
        selected = dict(selected)

        official_name = humanize_tsetmc_name((info or {}).get('lVal30'))
        if len(group) > 1 and official_name:
            # The two Fipiran rows disagree; TSETMC is the identity authority
            # for a tradable symbol, so do not pick either conflicting label.
            selected['name'] = official_name
        if suspicious_fund_name(selected) and official_name:
            selected['name'] = official_name

        official_symbol = normalize_persian_text((info or {}).get('lVal18AFC'))
        if not normalize_persian_text(selected.get('smallSymbolName')) and official_symbol:
            selected['smallSymbolName'] = official_symbol
        reconciled.append(selected)

    return reconciled + unkeyed


def connect():
    global SCHEMA_READY
    db = database_connect(DB_PATH, timeout=30)
    if SCHEMA_READY:
        return db
    with SCHEMA_LOCK:
        if SCHEMA_READY:
            return db
        db.execute('''
      CREATE TABLE IF NOT EXISTS fipiran_snapshots (
        snapshot_date TEXT PRIMARY KEY,
        items_json TEXT NOT NULL,
        item_count INTEGER NOT NULL,
        fetched_at TEXT NOT NULL
      )
    ''')
        db.execute('CREATE INDEX IF NOT EXISTS fipiran_snapshots_fetched_idx ON fipiran_snapshots(fetched_at DESC)')
        db.execute('''
      CREATE TABLE IF NOT EXISTS fipiran_fund_registry (
        identity_key TEXT PRIMARY KEY,
        metadata_json TEXT NOT NULL,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    ''')
        db.execute('CREATE INDEX IF NOT EXISTS fipiran_fund_registry_last_seen_idx ON fipiran_fund_registry(last_seen DESC)')
        db.execute('''
      CREATE TABLE IF NOT EXISTS fipiran_compare_cache (
        requested_date TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        source_revision TEXT NOT NULL,
        generated_at TEXT NOT NULL
      )
    ''')
        ensure_fund_master_schema(db)
        ensure_tsetmc_fund_schema(db)
        SCHEMA_READY = True
    return db


def class_cache_version(requested_day=None):
    affected = requested_day and "2026-11-15" <= requested_day <= "2026-12-20"
    return COMPARE_SCHEMA_VERSION + ("-agah-class-v1" if affected else "")


def snapshot_revision(db=None, requested_day=None):
    """Cheap fingerprint used to invalidate materialized compare responses."""
    owns_connection = db is None
    db = db or connect()
    try:
        current_day = datetime.now(TEHRAN).date().isoformat()
        row = db.execute('''
          SELECT COUNT(*) AS count, COALESCE(MAX(snapshot_date), '') AS latest,
                 COALESCE(SUM(item_count), 0) AS items,
                 COALESCE(MAX(CASE WHEN snapshot_date != ? THEN fetched_at ELSE '' END), '') AS historical_fetch
          FROM fipiran_snapshots
        ''', (current_day,)).fetchone()
        master = db.execute('''
          SELECT COUNT(*) AS count, COALESCE(MAX(updated_at), '') AS latest
          FROM fund_master
        ''').fetchone()
        tsetmc = db.execute('''
          SELECT COUNT(*) AS count,
                 COALESCE(MAX(aum_date), '') AS aum_date,
                 COALESCE(MAX(nav_date), '') AS nav_date
          FROM fund_tsetmc_latest
        ''').fetchone()
        return f"{class_cache_version(requested_day)}:{row['count']}:{row['latest']}:{row['items']}:{row['historical_fetch']}:{master['count']}:{tsetmc['count']}:{tsetmc['aum_date']}:{tsetmc['nav_date']}"
    finally:
        if owns_connection:
            db.close()


def read_compare_cache(requested_day):
    """Return a materialized response and whether it matches current snapshots."""
    with connect() as db:
        row = db.execute(
            'SELECT payload_json, source_revision, generated_at FROM fipiran_compare_cache WHERE requested_date=?',
            (requested_day,),
        ).fetchone()
        if not row or not str(row['source_revision'] or '').startswith(class_cache_version(requested_day) + ':'):
            return None
        return {
            'payloadJson': row['payload_json'],
            'generatedAt': row['generated_at'],
            'fresh': row['source_revision'] == snapshot_revision(db, requested_day),
        }


def write_compare_cache(requested_day, payload):
    payload_json = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
    generated_at = datetime.now(timezone.utc).isoformat()
    with connect() as db:
        db.execute('''
          INSERT INTO fipiran_compare_cache(requested_date, payload_json, source_revision, generated_at)
          VALUES(?,?,?,?)
          ON CONFLICT(requested_date) DO UPDATE SET
            payload_json=excluded.payload_json,
            source_revision=excluded.source_revision,
            generated_at=excluded.generated_at
        ''', (requested_day, payload_json, snapshot_revision(db, requested_day), generated_at))
    return payload_json


def months_before(day, count):
    month_index = day.year * 12 + day.month - 1 - count
    year, month_zero = divmod(month_index, 12)
    month = month_zero + 1
    return day.replace(year=year, month=month, day=min(day.day, calendar.monthrange(year, month)[1]))


def default_compare_dates(today=None):
    """Dates needed by default category/ranking screens."""
    today = today or datetime.now(TEHRAN).date()
    one_month = months_before(today, 1)
    span = (today - one_month).days
    prior_start = one_month - timedelta(days=span)
    return list(dict.fromkeys(day.isoformat() for day in (today, one_month, prior_start)))


def warm_compare_cache(days=None):
    warmed = {}
    for requested_day in days or default_compare_dates():
        payload = compare_snapshot(requested_day)
        write_compare_cache(requested_day, payload)
        warmed[requested_day] = len(payload.get('items') or [])
    return warmed


def read_snapshot(day):
    with connect() as db:
        row = db.execute(
            'SELECT items_json, fetched_at FROM fipiran_snapshots WHERE snapshot_date=?',
            (day,),
        ).fetchone()
    if not row:
        return None
    return {'date': day, 'items': [reconcile_shared_class(item) for item in json.loads(row['items_json'])], 'fetchedAt': row['fetched_at']}


def read_snapshots(days):
    """Read a bounded date set with one SQLite query instead of one connection per day."""
    unique_days = list(dict.fromkeys(days))
    if not unique_days:
        return {}
    placeholders = ','.join('?' for _ in unique_days)
    with connect() as db:
        rows = db.execute(
            f'''SELECT snapshot_date, items_json, fetched_at
                FROM fipiran_snapshots
                WHERE snapshot_date IN ({placeholders})''',
            unique_days,
        ).fetchall()
    return {
        row['snapshot_date']: {
            'date': row['snapshot_date'],
            'items': [reconcile_shared_class(item) for item in json.loads(row['items_json'])],
            'fetchedAt': row['fetched_at'],
        }
        for row in rows
    }


def fipiran_redemption_observations(requested):
    """Unmerged Fipiran rows only; never use older than seven calendar days."""
    days = [(requested - timedelta(days=i)).isoformat() for i in range(8)]
    snapshots = read_snapshots(days)
    observations = {}
    for day in days:
        for item in snapshots.get(day, {}).get('items', []):
            reg = str(item.get('regNo') or '').strip()
            symbol = str(item.get('smallSymbolName') or '').strip()
            effective = str(item.get('date') or day)[:10]
            nav = positive_number(item.get('cancelNav'))
            if not reg or not nav or not days[-1] <= effective <= days[0]:
                continue
            key = (reg, symbol)
            if key not in observations or effective > observations[key]['date']:
                observations[key] = dict(regNo=reg, symbol=symbol, date=effective, nav=nav,
                                         units=positive_number(item.get('investedUnits')))
    return list(observations.values())


def read_older_stored_snapshots(before_day, limit=180):
    """Read older local observations without making historical source calls."""
    with connect() as db:
        rows = db.execute('''
          SELECT snapshot_date, items_json, fetched_at
          FROM fipiran_snapshots
          WHERE snapshot_date < ?
          ORDER BY snapshot_date DESC
          LIMIT ?
        ''', (before_day, limit)).fetchall()
    return [
        {
            'date': row['snapshot_date'],
            'items': [reconcile_shared_class(item) for item in json.loads(row['items_json'])],
            'fetchedAt': row['fetched_at'],
        }
        for row in rows
    ]


def save_snapshot(day, items):
    fetched_at = datetime.now(timezone.utc).isoformat()
    payload = json.dumps(items, ensure_ascii=False, separators=(',', ':'))
    with connect() as db:
        db.execute('''
          INSERT INTO fipiran_snapshots(snapshot_date, items_json, item_count, fetched_at)
          VALUES(?,?,?,?)
          ON CONFLICT(snapshot_date) DO UPDATE SET
            items_json=excluded.items_json,
            item_count=excluded.item_count,
            fetched_at=excluded.fetched_at
        ''', (day, payload, len(items), fetched_at))
        upsert_registry_items(db, day, items, fetched_at)
        sync_fund_master_items(db, items, observation_day(fetched_at), 'fipiran', False, fetched_at)
    return {'date': day, 'items': items, 'fetchedAt': fetched_at}


def fetch_snapshot(day, attempts=3):
    body = json.dumps({'data': {'date': day}}).encode()
    request = urllib.request.Request(BASE_URL, data=body, headers={
        'User-Agent': USER_AGENT,
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'Content-Type': 'application/json',
    }, method='POST')
    last_error = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=30, context=SSL_CONTEXT) as response:
                payload = read_json_response(response)
            items = reconcile_snapshot_items(payload.get('items') or [])
            return save_snapshot(day, items)
        except Exception as error:
            last_error = error
            if attempt + 1 < attempts:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f'Fipiran unavailable for {day}: {last_error}')


def get_or_fetch(day, refresh=False):
    cached = None if refresh else read_snapshot(day)
    if cached is not None:
        return cached
    with _fetch_locks_guard:
        day_lock = _fetch_locks.setdefault(day, threading.Lock())
    with day_lock:
        # A concurrent request may have populated this date while we waited.
        cached = None if refresh else read_snapshot(day)
        return cached if cached is not None else fetch_snapshot(day)


def fetch_days(days, refresh=False, workers=4):
    results = {}
    errors = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(get_or_fetch, day, refresh): day for day in days}
        for future in as_completed(futures):
            day = futures[future]
            try:
                results[day] = future.result()
            except Exception as error:
                errors[day] = str(error)
    return results, errors


def fund_identity_key(item):
    """Fipiran sometimes reuses regNo for different tradable symbols/classes."""
    ins_code = str(item.get('insCode') or '').strip()
    if ins_code:
        return f'ins:{ins_code}'
    reg_no = str(item.get('regNo') or '').strip()
    symbol = str(item.get('smallSymbolName') or item.get('symbol') or '').strip()
    if reg_no and symbol:
        return f'reg-symbol:{reg_no}:{symbol}'
    if reg_no:
        return f'reg:{reg_no}'
    name = str(item.get('name') or '').strip()
    manager = str(item.get('manager') or '').strip()
    return f'name:{name}:{manager}' if name else ''


def fund_started_by(item, requested):
    initiated = str(item.get('initiationDate') or '').strip()[:10]
    if not initiated:
        return True
    try:
        return date.fromisoformat(initiated) <= requested
    except ValueError:
        return True


def has_value(value):
    if value is None:
        return False
    if isinstance(value, str):
        return value.strip() != ''
    return True


def iso_day(value):
    raw = str(value or '').strip()[:10]
    try:
        return date.fromisoformat(raw).isoformat()
    except ValueError:
        return None


def observation_day(fetched_at):
    try:
        observed = datetime.fromisoformat(str(fetched_at).replace('Z', '+00:00'))
        if observed.tzinfo is None:
            observed = observed.replace(tzinfo=timezone.utc)
        return observed.astimezone(TEHRAN).date().isoformat()
    except (TypeError, ValueError):
        return datetime.now(TEHRAN).date().isoformat()


def clamp_first_seen(first_seen, metadata):
    first = iso_day(first_seen)
    initiated = iso_day((metadata or {}).get('initiationDate'))
    if first and initiated:
        return max(first, initiated)
    return initiated or first


def fill_stable_metadata(existing, candidate):
    # Keep date-sensitive NAV/AUM fields from the nearest row, but repair
    # sparse classification/identity metadata from another row of the same fund.
    stable_fields = (
        'dividendIntervalPeriod',
        'fundType',
        'typeOfInvest',
        'initiationDate',
        'manager',
        'websiteAddress',
        'smallSymbolName',
        'insCode',
        'name',
    )
    for field in stable_fields:
        if field == 'name' and suspicious_fund_name(existing) and not suspicious_fund_name(candidate):
            existing[field] = candidate[field]
        elif not has_value(existing.get(field)) and has_value(candidate.get(field)):
            existing[field] = candidate[field]


def apply_master_identity(observation, master):
    """Force canonical identity over a source observation.

    NAV/AUM/return fields remain date-sensitive, while every identity and
    classification field comes from fund_master. A source can propose a rename
    in the audit log, but it cannot rename a public fund implicitly.
    """
    enriched = dict(observation or {})
    for field in REGISTRY_FIELDS:
        if has_value((master or {}).get(field)):
            enriched[field] = master[field]
    for field in ('_rasadFirstSeen', '_rasadLastSeen', '_rasadIdentitySource'):
        if field in (master or {}):
            enriched[field] = master[field]
    if '_rasadMarketInstruments' in (master or {}):
        enriched['_rasadMarketInstruments'] = master['_rasadMarketInstruments']
    return enriched


REGISTRY_FIELDS = (
    'regNo',
    'name',
    'smallSymbolName',
    'fundType',
    'typeOfInvest',
    'initiationDate',
    'manager',
    'insCode',
    'websiteAddress',
)


def registry_metadata(item):
    return {field: item.get(field) for field in REGISTRY_FIELDS if has_value(item.get(field))}


def merge_registry_metadata(existing, incoming):
    merged = dict(existing or {})
    for field, value in incoming.items():
        if has_value(value):
            if field == 'name':
                current_item = {
                    'name': merged.get('name'),
                    'smallSymbolName': merged.get('smallSymbolName') or incoming.get('smallSymbolName'),
                }
                incoming_item = {
                    'name': value,
                    'smallSymbolName': incoming.get('smallSymbolName') or merged.get('smallSymbolName'),
                }
                if not has_value(merged.get(field)) or not suspicious_fund_name(incoming_item) or suspicious_fund_name(current_item):
                    merged[field] = value
            elif not has_value(merged.get(field)) or field in ('smallSymbolName', 'manager', 'websiteAddress'):
                merged[field] = value
    return merged


def upsert_registry_items(db, snapshot_day, items, updated_at):
    observed_day = observation_day(updated_at)
    for item in items:
        identity_key = fund_identity_key(item)
        if not identity_key:
            continue
        incoming = registry_metadata(item)
        row = db.execute(
            'SELECT metadata_json, first_seen, last_seen FROM fipiran_fund_registry WHERE identity_key=?',
            (identity_key,),
        ).fetchone()
        if row:
            metadata = merge_registry_metadata(json.loads(row['metadata_json']), incoming)
            existing_first_seen = clamp_first_seen(row['first_seen'], metadata)
            incoming_first_seen = clamp_first_seen(observed_day, metadata)
            first_seen = min(existing_first_seen, incoming_first_seen)
            last_seen = max(row['last_seen'], observed_day)
        else:
            metadata = incoming
            first_seen = clamp_first_seen(observed_day, metadata)
            last_seen = observed_day
        db.execute('''
          INSERT INTO fipiran_fund_registry(identity_key, metadata_json, first_seen, last_seen, updated_at)
          VALUES(?,?,?,?,?)
          ON CONFLICT(identity_key) DO UPDATE SET
            metadata_json=excluded.metadata_json,
            first_seen=excluded.first_seen,
            last_seen=excluded.last_seen,
            updated_at=excluded.updated_at
        ''', (identity_key, json.dumps(metadata, ensure_ascii=False, separators=(',', ':')), first_seen, last_seen, updated_at))


def registry_count(db):
    return db.execute('SELECT COUNT(*) AS count FROM fipiran_fund_registry').fetchone()['count']


def rebuild_registry_if_empty():
    now = datetime.now(timezone.utc).isoformat()
    with connect() as db:
        if registry_count(db) > 0:
            return
        rows = db.execute('SELECT snapshot_date, items_json, fetched_at FROM fipiran_snapshots ORDER BY fetched_at ASC').fetchall()
        for row in rows:
            upsert_registry_items(db, row['snapshot_date'], [reconcile_shared_class(item) for item in json.loads(row['items_json'])], row['fetched_at'])


def read_registry_for(requested):
    # Compatibility name: callers now read the permanent normalized catalog.
    # Snapshot observations can enrich it, but can no longer rename or delete it.
    rebuild_registry_if_empty()
    with connect() as db:
        return read_fund_master_catalog(db, requested)


def fund_catalog_health():
    with connect() as db:
        summary = catalog_health(db)
        summary['tsetmcObservations'] = tsetmc_fund_health(db)
        return summary


def data_coverage(items, requested_day, data_day, fetched_at):
    current = 0
    fallback = 0
    undated = 0
    sources = set()
    for item in items:
        observation_day = item.get('_rasadReturnDate') or item.get('_rasadDataDate')
        if not observation_day:
            undated += 1
        elif observation_day == data_day:
            current += 1
        else:
            fallback += 1
        provenance = ' '.join(str(item.get(field) or '').lower() for field in (
            '_rasadIdentitySource', '_rasadUnitsSource', '_rasadNavSource',
            '_rasadAumSource', '_rasadReturnSource',
        ))
        if 'tsetmc' in provenance:
            sources.add('TSETMC')
        if 'fipiran' in provenance:
            sources.add('فیپیران')
    if items and not sources:
        sources.add('فیپیران')
    total = len(items)
    return {
        'requestedDate': requested_day,
        'dataDate': data_day,
        'lastReceivedAt': fetched_at,
        'total': total,
        'current': current,
        'fallback': fallback,
        'undated': undated,
        'sources': sorted(sources),
        'valid': total == current + fallback + undated,
    }


FIELD_FALLBACKS = {
    'aum': ('fundSize', 'netAsset'),
    'nav': ('cancelNav', 'statisticalNav', 'issueNav'),
    'units': ('investedUnits',),
}


def positive_number(value):
    try:
        number = float(value)
        return number if number > 0 else None
    except (TypeError, ValueError):
        return None


def remember_field_fallback(field_fallbacks, identity_key, item, snapshot_day, distance):
    """Keep the nearest valid observation per dynamic field group.

    Fipiran can publish a current identity row with blank dynamic metrics. That
    row must not erase the last valid AUM/NAV/unit observation kept in our DB.
    """
    per_fund = field_fallbacks.setdefault(identity_key, {})
    for group, fields in FIELD_FALLBACKS.items():
        values = {field: item.get(field) for field in fields if positive_number(item.get(field))}
        if not values:
            continue
        current = per_fund.get(group)
        if current is None or distance < current['distance']:
            per_fund[group] = {
                'distance': distance,
                'date': str(item.get('date') or snapshot_day)[:10],
                'values': values,
            }


def apply_field_fallbacks(item, observations):
    item = dict(item)
    for group, fields in FIELD_FALLBACKS.items():
        if any(positive_number(item.get(field)) for field in fields):
            continue
        fallback = (observations or {}).get(group)
        if not fallback:
            continue
        item.update(fallback['values'])
        if group == 'aum':
            value = positive_number(item.get('fundSize')) or positive_number(item.get('netAsset'))
            item['fundSize'] = value
            item['netAsset'] = value
        item[f'_rasad{group.capitalize()}Source'] = 'fipiran-fallback'
        item[f'_rasad{group.capitalize()}Date'] = fallback['date']
    return item


def compare_snapshot(requested_day, history_days=90, *, local_only=False):
    requested = date.fromisoformat(requested_day)
    today = datetime.now(TEHRAN).date()
    if local_only:
        # The interactive view uses the master registry for identity and only
        # scans the usable observation window, not archival fallback history.
        history_days = min(history_days, 14)
    if requested > today + timedelta(days=1):
        raise ValueError('future date')

    # Missing dates inside the maintained year are exceptional; older dates are
    # deliberately fetched on demand while the user sees the long-load message.
    candidates = [(requested - timedelta(days=offset)).isoformat() for offset in range(12)]
    candidate_snapshots = read_snapshots(candidates)
    missing = [day for day in candidates if day not in candidate_snapshots]
    if missing and not local_only:
        fetch_days(missing, workers=4)
        candidate_snapshots.update(read_snapshots(missing))

    base = None
    for candidate in candidates:
        snapshot = candidate_snapshots.get(candidate)
        if snapshot:
            if snapshot['items']:
                base = snapshot
                break
    if not base:
        if local_only:
            return None
        raise RuntimeError('no populated snapshot found')

    history = [(date.fromisoformat(base['date']) - timedelta(days=offset)).isoformat()
               for offset in range(1, history_days + 1)]
    history_snapshots = read_snapshots(history)
    missing = [day for day in history if day not in history_snapshots]
    if missing and not local_only:
        fetch_days(missing, workers=4)
        history_snapshots.update(read_snapshots(missing))

    # Completeness is fund-level, not date-level. Fipiran sometimes omits an
    # already-established fund for a few days and shows it again later. For
    # historical dates, look forward too, but never backfill a fund before its
    # own initiation date.
    future_limit = min(today, requested + timedelta(days=history_days))
    future = []
    if not local_only and requested < future_limit:
        future = [(requested + timedelta(days=offset)).isoformat()
                  for offset in range(1, (future_limit - requested).days + 1)]
        future_snapshots = read_snapshots(future)
        missing = [day for day in future if day not in future_snapshots]
        if missing and not local_only:
            fetch_days(missing, workers=4)
            future_snapshots.update(read_snapshots(missing))
    else:
        future_snapshots = {}

    registry = read_registry_for(requested)
    merged = {key: dict(metadata) for key, metadata in registry.items()}
    with connect() as db:
        master_mapping = fund_master_identity_map(db)
    complete_reg_nos = {
        str(item.get('regNo') or '').strip()
        for item in registry.values()
        if item.get('typeOfInvest') == 'Negotiable' and has_market_identity(item)
    }
    best_distance = {key: 10**9 for key in merged}
    field_fallbacks = {}
    # Dynamic financial fields are point-in-time facts.  A later snapshot may
    # help us discover that a fund existed, but it must never fill AUM/NAV/unit
    # values for an earlier requested date (that leaks future data into flows).
    sources = [base]
    for day in history:
        snapshot = history_snapshots.get(day)
        if snapshot:
            sources.append(snapshot)
    # The source may stop publishing an established fund for several months.
    # Use our stored observations beyond the normal 90-day comparison window
    # as a last-valid-value fallback; never refetch those dates here.
    if history and not local_only:
        sources.extend(read_older_stored_snapshots(min(history)))
    for snapshot in sources:
        snapshot_day = date.fromisoformat(snapshot['date'])
        distance = abs((snapshot_day - requested).days)
        for item in snapshot['items']:
            if is_incomplete_tradable_alias(item, complete_reg_nos):
                continue
            if snapshot_day > requested and not fund_started_by(item, requested):
                continue
            # Some cached keys contain data downloaded later than that key.
            # A real source date must never be backdated into a baseline.
            source_day = str(item.get('date') or snapshot['date'])[:10]
            if source_day > requested.isoformat():
                continue
            identity_key = resolve_master_fund_id(item, master_mapping)
            if not identity_key:
                continue
            remember_field_fallback(
                field_fallbacks, identity_key, item, snapshot['date'], distance,
            )
            if identity_key not in merged:
                merged[identity_key] = registry_metadata(item)
                best_distance[identity_key] = 10**9
            if distance < best_distance.get(identity_key, 10**9):
                stable = dict(merged[identity_key])
                enriched = apply_master_identity(item, stable)
                enriched['_rasadDataDate'] = snapshot['date']
                enriched['_rasadUnitsDate'] = source_day
                enriched['_rasadNavDate'] = source_day
                enriched['_rasadAumDate'] = source_day
                enriched['_rasadIdentityKey'] = identity_key
                merged[identity_key] = enriched
                best_distance[identity_key] = distance

    # Future rows are identity-only fallbacks.  Registry/master data normally
    # already covers these funds; this branch only preserves completeness when
    # an established fund was temporarily absent from the source.
    for day in future:
        snapshot = future_snapshots.get(day)
        if not snapshot:
            continue
        for item in snapshot['items']:
            if not fund_started_by(item, requested):
                continue
            identity_key = resolve_master_fund_id(item, master_mapping)
            if identity_key and identity_key not in merged:
                merged[identity_key] = registry_metadata(item)
                best_distance[identity_key] = 10**9

    merged = {
        identity_key: apply_field_fallbacks(item, field_fallbacks.get(identity_key))
        for identity_key, item in merged.items()
    }

    with connect() as db:
        tse_daily, tse_latest = tsetmc_observations_for_date(db, requested)
    merged = overlay_tsetmc(merged, tse_daily, tse_latest, requested)

    items = []
    for identity_key, item in merged.items():
        if best_distance.get(identity_key, 10**9) == 10**9:
            item = dict(item)
            item.setdefault('_rasadDataDate', None)
            item['_rasadIdentityKey'] = identity_key
        item['_rasadIdentityKey'] = identity_key
        field_specs = {
            'aum': ('_rasadAumSource', '_rasadAumDate', 'fipiran', item.get('_rasadDataDate'), 14),
            'nav': ('_rasadNavSource', '_rasadNavDate', 'fipiran', item.get('_rasadDataDate'), 14),
            'units': ('_rasadUnitsSource', '_rasadUnitsDate', 'fipiran', item.get('_rasadDataDate'), 14),
            'return': ('_rasadReturnSource', '_rasadReturnDate', 'fipiran', item.get('_rasadDataDate'), 14),
        }
        field_values = {
            'aum': (item.get('fundSize'), item.get('netAsset')),
            'nav': (item.get('cancelNav'), item.get('statisticalNav'), item.get('issueNav')),
            'units': (item.get('investedUnits'),),
            'return': (item.get('_rasadReturnValue'),),
        }
        observations = {}
        for field, (source_key, date_key, fallback_source, fallback_date, max_age_days) in field_specs.items():
            has_observation = any(positive_number(value) for value in field_values[field])
            observed_date = (item.get(date_key) or fallback_date) if has_observation else None
            try:
                age_days = abs((requested - date.fromisoformat(str(observed_date)[:10])).days)
            except (TypeError, ValueError):
                age_days = None
            observations[field] = {
                'source': (item.get(source_key) or fallback_source) if has_observation else None,
                'date': observed_date,
                'maxAgeDays': max_age_days,
                'ageDays': age_days,
                'eligible': has_observation and age_days is not None and age_days <= max_age_days,
            }
        eligible_count = sum(observation['eligible'] for observation in observations.values())
        item['_rasadFieldObservations'] = observations
        item['_rasadDataQuality'] = 'complete' if eligible_count == len(observations) else 'partial' if eligible_count else 'stale'
        items.append(item)

    coverage = data_coverage(items, requested_day, base['date'], base['fetchedAt'])
    return {
        'requestedDate': requested_day,
        'date': base['date'],
        'items': items,
        'fetchedAt': base['fetchedAt'],
        'coverage': coverage,
    }


def overlay_current_snapshot(payload, requested_day):
    requested = date.fromisoformat(str(requested_day)[:10])
    if requested != datetime.now(TEHRAN).date():
        return payload
    # Coalesce overlapping readers only. No completed response is retained,
    # so this adds no TTL/freshness delay and the next request reads sources
    # again. Include the full base fingerprint to avoid mixing snapshot versions.
    fingerprint = hashlib.sha256(json.dumps(
        payload, ensure_ascii=False, separators=(',', ':'), sort_keys=True,
    ).encode()).digest()
    key = (requested.isoformat(), fingerprint)
    with LIVE_OVERLAY_LOCK:
        future = LIVE_OVERLAY_PENDING.get(key)
        leader = future is None
        if leader:
            future = Future()
            LIVE_OVERLAY_PENDING[key] = future
    if not leader:
        return future.result()
    try:
        result = _overlay_current_snapshot(payload, requested_day)
        future.set_result(result)
        return result
    except BaseException as error:
        future.set_exception(error)
        raise
    finally:
        with LIVE_OVERLAY_LOCK:
            LIVE_OVERLAY_PENDING.pop(key, None)


def _overlay_current_snapshot(payload, requested_day):
    """Overlay today's cached compare payload with the newest source rows.

    The expensive historical comparison remains materialized, while current
    Fipiran/TSETMC values are joined at request time. This prevents a five-minute
    response cache from hiding a 25-second ingestion cycle.
    """
    requested = date.fromisoformat(str(requested_day)[:10])
    if requested != datetime.now(TEHRAN).date():
        return payload

    result = dict(payload or {})
    items = [dict(item) for item in (result.get('items') or [])]
    by_id = {str(item.get('_rasadIdentityKey') or ''): item for item in items}
    latest_fipiran = read_snapshot(requested.isoformat())

    with connect() as db:
        # A materialized snapshot already has an initialized master catalog.
        # Read its current identity links without rerunning bootstrap repairs
        # (hundreds of writes) for every visitor's live refresh. Ingestion and
        # catalog maintenance remain responsible for those migrations.
        master_mapping = {
            (row['source'], row['source_key']): row['fund_id']
            for row in db.execute(
                'SELECT source, source_key, fund_id FROM fund_source_identity'
            ).fetchall()
        }
        if latest_fipiran:
            for source_item in latest_fipiran['items']:
                if str(source_item.get('date') or latest_fipiran['date'])[:10] > requested.isoformat():
                    continue
                identity_key = resolve_master_fund_id(source_item, master_mapping)
                target = by_id.get(identity_key)
                if not target:
                    continue
                # Identity/classification is owned by fund_master. Every other
                # source field is a current observation and may safely refresh.
                fixed_income = str(target.get('fundType')) == '4'
                for key, value in source_item.items():
                    if key not in REGISTRY_FIELDS and not key.startswith('_'):
                        if not (fixed_income and key in ('fundSize', 'netAsset')):
                            target[key] = value
                target['_rasadDataDate'] = latest_fipiran['date']
                if fixed_income:
                    requested_day = requested.isoformat()
                    incoming_day = aum_day(source_item.get('date'), requested_day)
                    previous_day = aum_day(target.get('_rasadAumDate'), requested_day)
                    incoming_aum = positive_number(source_item.get('fundSize')) or positive_number(source_item.get('netAsset'))
                    previous_aum = positive_number(target.get('fundSize')) or positive_number(target.get('netAsset'))
                    if incoming_aum and incoming_day and (not previous_aum or not previous_day or incoming_day >= previous_day):
                        target['fundSize'] = target['netAsset'] = incoming_aum
                        target['_rasadAumSource'] = 'fipiran-live-fallback'
                        target['_rasadAumDate'] = incoming_day
                else:
                    target['_rasadAumSource'] = 'fipiran-live-fallback'
                    target['_rasadAumDate'] = aum_day(source_item.get('date'), requested.isoformat()) if str(target.get('fundType')) == '22' else latest_fipiran['date']
                target['_rasadNavSource'] = 'fipiran-live-fallback'
                target['_rasadNavDate'] = str(source_item.get('date') or latest_fipiran['date'])[:10]
                target['_rasadUnitsSource'] = 'fipiran-live-fallback'
                target['_rasadUnitsDate'] = str(source_item.get('date') or latest_fipiran['date'])[:10]
                target['_rasadFlowUnits'] = positive_number(source_item.get('investedUnits'))
                target['_rasadFlowUnitsSource'] = 'fipiran'
                target['_rasadFlowUnitsDate'] = target['_rasadUnitsDate']
                target['_rasadFlowNav'] = positive_number(source_item.get('cancelNav') or source_item.get('statisticalNav') or source_item.get('issueNav'))

        tse_daily, tse_latest = tsetmc_observations_for_date(db, requested)
        overlay_tsetmc(by_id, tse_daily, tse_latest, requested)
        live_rows = [row.get('fetched_at') for row in tse_latest.values() if row.get('fetched_at')]

    # overlay_tsetmc deliberately returns replacement dictionaries. Rebind the
    # response list to those dictionaries; otherwise the API keeps serving the
    # pre-overlay Fipiran objects even though fresh TSETMC rows were read.
    items = [by_id.get(str(item.get('_rasadIdentityKey') or ''), item) for item in items]

    for item in items:
        observations = dict(item.get('_rasadFieldObservations') or {})
        for field, value, source_key, date_key in (
            ('aum', positive_number(item.get('fundSize') or item.get('netAsset')), '_rasadAumSource', '_rasadAumDate'),
            ('nav', positive_number(item.get('cancelNav') or item.get('statisticalNav') or item.get('issueNav')), '_rasadNavSource', '_rasadNavDate'),
            ('units', positive_number(item.get('investedUnits')), '_rasadUnitsSource', '_rasadUnitsDate'),
            ('return', positive_number(item.get('_rasadReturnValue')), '_rasadReturnSource', '_rasadReturnDate'),
        ):
            observed = item.get(date_key)
            age = (requested - date.fromisoformat(str(observed)[:10])).days if value and observed else None
            eligible = age is not None
            if field in ('nav', 'return') or (field == 'aum' and str(item.get('fundType')) in ('4', '22')):
                eligible = age is not None and 0 <= age <= 14
            observations[field] = {
                'source': item.get(source_key) if value else None,
                'date': observed if value else None,
                'maxAgeDays': 14,
                'ageDays': age,
                'eligible': eligible,
            }
        item['_rasadFieldObservations'] = observations

    fetched_values = [result.get('fetchedAt')]
    if latest_fipiran:
        fetched_values.append(latest_fipiran.get('fetchedAt'))
    fetched_values.extend(live_rows)
    result['items'] = items
    result['date'] = requested.isoformat()
    result['fetchedAt'] = max(value for value in fetched_values if value)
    result['live'] = True
    return result


def date_range(days, end=None):
    end = end or datetime.now(TEHRAN).date()
    return [(end - timedelta(days=offset)).isoformat() for offset in range(days)]
