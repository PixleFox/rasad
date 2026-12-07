#!/usr/bin/env python3
"""Fetch TSETMC-first fund metrics and persist their dated observations."""

import argparse
import json
import ssl
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

from fipiran_store import connect, warm_compare_cache
from fund_master_store import bootstrap, upsert_fund
from tsetmc_fund_store import health, save_fund_observation
from tsetmc_fund_discovery import discover_market_funds, fetch_market_watch_text, parse_market_funds
from http_transfer import read_json_response


BASE_URL = 'https://cdn.tsetmc.com/api/'
SSL_CONTEXT = ssl._create_unverified_context()
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Rasad data service)',
    'Accept': 'application/json',
    'Accept-Encoding': 'gzip',
    'Referer': 'https://www.tsetmc.com/',
}


def fetch_json(endpoint, retries=3, timeout=18):
    last_error = None
    for attempt in range(retries):
        try:
            request = urllib.request.Request(BASE_URL + endpoint, headers=HEADERS)
            with urllib.request.urlopen(request, timeout=timeout, context=SSL_CONTEXT) as response:
                return read_json_response(response)
        except Exception as error:
            last_error = error
            time.sleep(0.35 * (attempt + 1))
    raise last_error


def fetch_target(target, default_history_days):
    ins_code = target['ins_code']
    history_days = 500 if target['daily_count'] == 0 else default_history_days
    instrument_payload = fetch_json(f'Instrument/GetInstrumentInfo/{ins_code}')
    try:
        etf_payload = fetch_json(f'Fund/GetETFByInsCode/{ins_code}')
    except Exception:
        etf_payload = {}
    try:
        daily_payload = fetch_json(f'ClosingPrice/GetClosingPriceDailyList/{ins_code}/{history_days}')
    except Exception:
        daily_payload = {}
    return {
        **target,
        'instrument': (instrument_payload or {}).get('instrumentInfo') or {},
        'etf': (etf_payload or {}).get('etf') or {},
        'daily': (daily_payload or {}).get('closingPriceDaily') or [],
    }


def load_targets():
    with connect() as db:
        bootstrap(db)
        rows = db.execute('''
          SELECT f.fund_id, f.ins_code,
                 (SELECT COUNT(*) FROM fund_tsetmc_daily d WHERE d.fund_id=f.fund_id) AS daily_count
          FROM fund_master f
          WHERE f.status='active' AND f.trade_method='Negotiable'
            AND f.ins_code IS NOT NULL AND f.ins_code != ''
          ORDER BY f.fund_id
        ''').fetchall()
    return [dict(row) for row in rows]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--workers', type=int, default=10)
    parser.add_argument('--history-days', type=int, default=20)
    parser.add_argument('--limit', type=int, default=0)
    parser.add_argument('--ins-code', action='append', default=[])
    parser.add_argument('--skip-discovery', action='store_true')
    args = parser.parse_args()
    discovery = None
    if not args.skip_discovery:
        market_funds = parse_market_funds(fetch_market_watch_text())
        if not market_funds:
            raise RuntimeError('TSETMC discovery returned zero fund instruments')
        with connect() as db:
            bootstrap(db)
            discovery = discover_market_funds(db, market_funds)
            db.commit()
    targets = load_targets()
    if args.ins_code:
        selected = {str(value).strip() for value in args.ins_code if str(value).strip()}
        targets = [target for target in targets if str(target['ins_code']) in selected]
    if args.limit > 0:
        targets = targets[:args.limit]
    results = []
    errors = []
    with ThreadPoolExecutor(max_workers=max(1, min(args.workers, 16))) as pool:
        futures = {pool.submit(fetch_target, target, args.history_days): target for target in targets}
        for future in as_completed(futures):
            target = futures[future]
            try:
                results.append(future.result())
            except Exception as error:
                errors.append({'fundId': target['fund_id'], 'insCode': target['ins_code'], 'error': str(error)[:180]})

    fetched_at = datetime.now(timezone.utc).isoformat()
    with connect() as db:
        for result in results:
            info = result['instrument']
            identity_item = {
                'insCode': result['ins_code'],
                'name': info.get('lVal30'),
                'smallSymbolName': info.get('lVal18AFC'),
                'typeOfInvest': 'Negotiable',
            }
            save_fund_observation(
                db, result['fund_id'], result['instrument'], result['etf'],
                result['daily'], fetched_at,
            )
            first_trade = db.execute('''
              SELECT MIN(observation_date) AS day FROM fund_tsetmc_daily
              WHERE fund_id=? AND (trade_count > 0 OR trade_volume > 0)
            ''', (result['fund_id'],)).fetchone()['day']
            if first_trade:
                identity_item['initiationDate'] = first_trade
            upsert_fund(db, identity_item, fetched_at[:10], 'tsetmc', False, fetched_at)
        summary = health(db)
    warmed = warm_compare_cache()
    print(json.dumps({
        'ok': not errors, 'targets': len(targets), 'stored': len(results),
        'failed': len(errors), 'errors': errors[:30], 'health': summary,
        'warmedCompareDates': warmed, 'discovery': discovery,
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
