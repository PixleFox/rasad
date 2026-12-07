#!/usr/bin/env python3
"""Discover every currently listed TSETMC fund and attach it to the stable catalog."""

import gzip
import json
import re
import ssl
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone

from fund_master_store import normalize_text, upsert_fund


MARKET_WATCH_URL = 'https://old.tsetmc.com/tsev2/data/MarketWatchPlus.aspx?h=0&r=0'
INSTRUMENT_URL = 'https://cdn.tsetmc.com/api/Instrument/GetInstrumentInfo/{}'
FUND_FLOWS = {'1', '2', '6', '7'}
# TSETMC uses these market groups for secondary trading boards.  They are
# alternate order books for the same fund, not new fund identities. Symbols
# ending in 2 and 4 are both secondary boards; `QT` is used by commodities.
SECONDARY_GROUPS = {'52', '54', 'H2', 'H4', '2A', '4A', 'T2', 'T4', 'QT'}
STOP_WORDS = {
    'صندوق', 'سرمایه', 'گذاری', 'س', 'ص', 'در', 'اوراق', 'بهادار', 'درآمد',
    'ثابت', 'نوع', 'سهامی', 'شاخصی', 'بخشی', 'مبتنی', 'بر', 'قابل', 'معامله',
}


def fetch_market_watch_text(timeout=30):
    request = urllib.request.Request(MARKET_WATCH_URL, headers={
        'User-Agent': 'Mozilla/5.0 (Rasad fund discovery)',
        'Accept-Encoding': 'gzip',
        'Referer': 'https://old.tsetmc.com/',
    })
    with urllib.request.urlopen(request, timeout=timeout, context=ssl._create_unverified_context()) as response:
        raw = response.read()
        if raw[:2] == b'\x1f\x8b':
            raw = gzip.decompress(raw)
        return raw.decode('utf-8', errors='replace')


def fetch_instrument_record(ins_code, timeout=15):
    request = urllib.request.Request(INSTRUMENT_URL.format(ins_code), headers={
        'User-Agent': 'Mozilla/5.0 (Rasad fund discovery)',
        'Referer': 'https://www.tsetmc.com/',
    })
    with urllib.request.urlopen(request, timeout=timeout, context=ssl._create_unverified_context()) as response:
        info = (json.load(response) or {}).get('instrumentInfo') or {}
    symbol = normalize_text(info.get('lVal18AFC'))
    if not symbol:
        return None
    return {
        'insCode': str(ins_code),
        'symbol': symbol,
        'name': normalize_text(info.get('lVal30')),
        'flow': str(info.get('flow') or ''),
        'group': str(info.get('cgrValCot') or ''),
    }


def parse_market_funds(payload):
    funds = []
    seen = set()
    for section in str(payload or '').split('@'):
        for record in section.split(';'):
            fields = record.split(',')
            if len(fields) != 26 or not fields[0].isdigit():
                continue
            # TSETMC sector 68 is investment funds. Flows 1/2/6/7 are fund
            # instruments; flow 3 is futures/options on funds and is excluded.
            if fields[18] != '68' or fields[17] not in FUND_FLOWS:
                continue
            ins_code = fields[0]
            if ins_code in seen:
                continue
            seen.add(ins_code)
            funds.append({
                'insCode': ins_code,
                'symbol': normalize_text(fields[2]),
                'name': normalize_text(fields[3]),
                'flow': fields[17],
                'yVal': fields[22],
                'group': fields[25],
            })
    return funds


def display_symbol(record):
    symbol = normalize_text(record.get('symbol'))
    if record.get('group') in SECONDARY_GROUPS:
        return re.sub(r'[۰-۹0-9]+$', '', symbol).strip() or symbol
    return symbol


def name_tokens(value):
    text = normalize_text(value)
    text = re.sub(r'[.،,:;()/_-]+', ' ', text)
    tokens = []
    for token in text.split():
        token = re.sub(r'[۰-۹0-9]+$', '', token).strip()
        if token and token not in STOP_WORDS and len(token) > 1:
            tokens.append(token)
    return frozenset(tokens)


def infer_fund_type(record):
    text = normalize_text(f"{record.get('name')} {record.get('symbol')}")
    if record.get('flow') == '7' or record.get('group') in {'QS', 'Q1'}:
        return 5
    if re.search(r'اهرم', text):
        return 22
    if re.search(r'بخشی', text):
        return 21
    if re.search(r'شاخص', text):
        return 23
    if re.search(r'املاک|مستغلات', text):
        return 18
    if re.search(r'پروژه', text):
        return 13
    if re.search(r'جسور|ونچر', text):
        return 12
    if re.search(r'مختلط', text):
        return 7
    if re.search(r'درآمد.?ثابت|ثابت|-د(?:\s|$)', text):
        return 4
    if re.search(r'سهام|سهامی|-س(?:\s|$)', text):
        return 6
    return None


def _existing_indexes(db):
    rows = db.execute('''
      SELECT fund_id, canonical_name, symbol, ins_code
      FROM fund_master WHERE status='active'
    ''').fetchall()
    by_ins = {}
    by_symbol = defaultdict(set)
    token_rows = []
    for row in rows:
        fund_id = row['fund_id']
        if row['ins_code']:
            by_ins[str(row['ins_code'])] = fund_id
        symbol = normalize_text(row['symbol'])
        if symbol:
            by_symbol[symbol].add(fund_id)
        tokens = name_tokens(row['canonical_name'])
        if len(tokens) >= 2:
            token_rows.append((fund_id, tokens))
    for row in db.execute("SELECT source_key, fund_id FROM fund_source_identity WHERE source='tsetmc'").fetchall():
        by_ins[str(row['source_key'])] = row['fund_id']
    return by_ins, by_symbol, token_rows


def _unique_name_match(candidate_tokens, token_rows):
    if len(candidate_tokens) < 2:
        return None
    matches = {
        fund_id for fund_id, existing in token_rows
        if candidate_tokens <= existing or existing <= candidate_tokens
    }
    return next(iter(matches)) if len(matches) == 1 else None


def _link_source(db, fund_id, ins_code, observed_day, record=None):
    db.execute('''
      INSERT INTO fund_source_identity(source, source_key, fund_id, first_seen, last_seen)
      VALUES('tsetmc',?,?,?,?)
      ON CONFLICT(source, source_key) DO UPDATE SET
        fund_id=excluded.fund_id,
        last_seen=MAX(fund_source_identity.last_seen, excluded.last_seen)
    ''', (str(ins_code), fund_id, observed_day, observed_day))
    if record and normalize_text(record.get('symbol')):
        db.execute('''
          INSERT INTO fund_market_instrument(
            source, source_key, fund_id, symbol, display_name, flow,
            market_group, first_seen, last_seen
          ) VALUES('tsetmc',?,?,?,?,?,?,?,?)
          ON CONFLICT(source, source_key) DO UPDATE SET
            fund_id=excluded.fund_id,
            symbol=excluded.symbol,
            display_name=excluded.display_name,
            flow=excluded.flow,
            market_group=excluded.market_group,
            last_seen=MAX(fund_market_instrument.last_seen, excluded.last_seen)
        ''', (
            str(ins_code), fund_id, normalize_text(record.get('symbol')),
            normalize_text(record.get('name')) or None, str(record.get('flow') or '') or None,
            str(record.get('group') or '') or None, observed_day, observed_day,
        ))


def backfill_missing_instruments(db, observed_day, fetcher=fetch_instrument_record):
    rows = db.execute('''
      SELECT source_identity.source_key, source_identity.fund_id
      FROM fund_source_identity AS source_identity
      LEFT JOIN fund_market_instrument AS instrument
        ON instrument.source='tsetmc' AND instrument.source_key=source_identity.source_key
      WHERE source_identity.source='tsetmc' AND instrument.source_key IS NULL
      ORDER BY source_identity.source_key
    ''').fetchall()
    stored = 0
    for row in rows:
        try:
            record = fetcher(row['source_key'])
        except Exception:
            record = None
        if not record:
            continue
        _link_source(db, row['fund_id'], row['source_key'], observed_day, record)
        stored += 1
    return stored


def discover_market_funds(db, records, observed_at=None):
    observed_at = observed_at or datetime.now(timezone.utc).isoformat()
    observed_day = observed_at[:10]
    previous = db.execute(
        "SELECT setting_value FROM fund_master_settings WHERE setting_key='tsetmc_discovery_count'"
    ).fetchone()
    previous_count = int(previous['setting_value']) if previous and str(previous['setting_value']).isdigit() else 0
    minimum = max(100, int(previous_count * 0.9)) if previous_count else 0
    if minimum and len(records) < minimum:
        raise RuntimeError(
            f'TSETMC discovery coverage dropped to {len(records)} instruments; minimum is {minimum}'
        )
    by_ins, by_symbol, token_rows = _existing_indexes(db)
    groups = defaultdict(list)
    for record in records:
        groups[display_symbol(record)].append(record)

    summary = {
        'marketFunds': len(records), 'groups': len(groups), 'newFunds': 0,
        'linkedInstruments': 0, 'knownInstruments': 0, 'ambiguous': [],
    }
    for base_symbol, candidates in sorted(groups.items()):
        candidates.sort(key=lambda row: (
            row.get('group') in SECONDARY_GROUPS,
            normalize_text(row.get('symbol')) != base_symbol,
            row.get('insCode'),
        ))
        known_ids = {by_ins[row['insCode']] for row in candidates if row['insCode'] in by_ins}
        symbol_ids = set(by_symbol.get(base_symbol) or ())
        fund_id = next(iter(known_ids)) if len(known_ids) == 1 else None
        if not fund_id and len(symbol_ids) == 1:
            fund_id = next(iter(symbol_ids))
        if not fund_id:
            fund_id = _unique_name_match(name_tokens(candidates[0]['name']), token_rows)
        if len(known_ids) > 1 or (not fund_id and len(symbol_ids) > 1):
            summary['ambiguous'].append(base_symbol)
            continue

        preferred = candidates[0]
        if fund_id:
            for row in candidates:
                if row['insCode'] in by_ins:
                    summary['knownInstruments'] += 1
                else:
                    _link_source(db, fund_id, row['insCode'], observed_day, row)
                    summary['linkedInstruments'] += 1
            # Link first, then let the normal identity writer fill only empty
            # fields without overwriting the stable catalog.
            _link_source(db, fund_id, preferred['insCode'], observed_day, preferred)
            upsert_fund(db, {
                'insCode': preferred['insCode'],
                'name': preferred['name'],
                'smallSymbolName': base_symbol,
                'fundType': infer_fund_type(preferred),
                'typeOfInvest': 'Negotiable',
            }, observed_day, 'tsetmc-discovery', False, observed_at)
            continue

        fund_id = upsert_fund(db, {
            'insCode': preferred['insCode'],
            'name': preferred['name'],
            'smallSymbolName': base_symbol,
            'fundType': infer_fund_type(preferred),
            'typeOfInvest': 'Negotiable',
        }, observed_day, 'tsetmc-discovery', False, observed_at)
        if not fund_id:
            summary['ambiguous'].append(base_symbol)
            continue
        summary['newFunds'] += 1
        _link_source(db, fund_id, preferred['insCode'], observed_day, preferred)
        by_ins[preferred['insCode']] = fund_id
        by_symbol[base_symbol].add(fund_id)
        tokens = name_tokens(preferred['name'])
        if len(tokens) >= 2:
            token_rows.append((fund_id, tokens))
        for row in candidates[1:]:
            _link_source(db, fund_id, row['insCode'], observed_day, row)
            summary['linkedInstruments'] += 1

    summary['backfilledInstruments'] = backfill_missing_instruments(db, observed_day)

    db.execute('''
      INSERT INTO fund_master_settings(setting_key, setting_value, updated_at)
      VALUES('tsetmc_discovery_count',?,?)
      ON CONFLICT(setting_key) DO UPDATE SET
        setting_value=excluded.setting_value, updated_at=excluded.updated_at
    ''', (str(len(records)), observed_at))
    return summary
