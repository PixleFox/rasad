#!/usr/bin/env python3
"""Refresh current fund observations within 30 seconds during market hours."""

import argparse
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

from fipiran_store import fetch_snapshot
from market_hours import market_is_open
from tsetmc_fund_store import health, save_fund_observation
from update_tsetmc_fund_data import load_targets
from fipiran_store import connect
from source_gateway import get_tsetmc_json


INTERVAL_SECONDS = 20
LOG = logging.getLogger('rasad-live-funds')
FIPIRAN_POOL = ThreadPoolExecutor(max_workers=1)
fipiran_future = None


def fetch_live_target(target):
    ins_code = target['ins_code']
    # Share the persisted upstream cache with browser requests instead of
    # downloading the same fund again via two independent pipelines.
    with connect() as db:
        instrument, _, _ = get_tsetmc_json(
            db, f'Instrument/GetInstrumentInfo/{ins_code}', instrument_reuse_seconds=60,
        )
        try:
            etf, _, _ = get_tsetmc_json(db, f'Fund/GetETFByInsCode/{ins_code}', ttl_seconds=15)
        except Exception:
            etf = {}
        try:
            closing, _, _ = get_tsetmc_json(db, f'ClosingPrice/GetClosingPriceInfo/{ins_code}', ttl_seconds=15)
        except Exception:
            closing = {}
    current = (closing or {}).get('closingPriceInfo') or {}
    return {
        **target,
        'instrument': (instrument or {}).get('instrumentInfo') or {},
        'etf': (etf or {}).get('etf') or {},
        'daily': [current] if current else [],
    }


def refresh_fipiran_snapshot():
    from zoneinfo import ZoneInfo
    today = datetime.now(ZoneInfo('Asia/Tehran')).date().isoformat()
    return fetch_snapshot(today, attempts=1)


def schedule_fipiran_refresh():
    global fipiran_future
    if fipiran_future is None or fipiran_future.done():
        if fipiran_future is not None:
            try:
                fipiran_future.result()
            except Exception as error:
                LOG.warning('Fipiran live fallback failed; retained last good snapshot: %s', str(error)[:180])
        fipiran_future = FIPIRAN_POOL.submit(refresh_fipiran_snapshot)


def run_cycle(workers=64):
    started = time.monotonic()
    targets = load_targets()
    results, errors = [], []
    with ThreadPoolExecutor(max_workers=max(1, min(workers, 80))) as pool:
        futures = {pool.submit(fetch_live_target, target): target for target in targets}
        for future in as_completed(futures):
            target = futures[future]
            try:
                results.append(future.result())
            except Exception as error:
                errors.append({'fundId': target['fund_id'], 'error': str(error)[:160]})

    fetched_at = datetime.now(timezone.utc).isoformat()
    with connect() as db:
        for result in results:
            save_fund_observation(
                db, result['fund_id'], result['instrument'], result['etf'],
                result['daily'], fetched_at,
            )
        summary = health(db)

    return {
        'ok': not errors,
        'targets': len(targets),
        'stored': len(results),
        'failed': len(errors),
        'seconds': round(time.monotonic() - started, 3),
        'fetchedAt': fetched_at,
        'health': summary,
        'errors': errors[:10],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--workers', type=int, default=64)
    parser.add_argument('--once', action='store_true')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--skip-fipiran', action='store_true')
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')

    while True:
        cycle_started = time.monotonic()
        if args.force or market_is_open():
            try:
                if not args.skip_fipiran:
                    schedule_fipiran_refresh()
                LOG.info('%s', json.dumps(run_cycle(args.workers), ensure_ascii=False))
            except Exception:
                LOG.exception('live fund refresh failed; last-known-good data retained')
        if args.once:
            return
        elapsed = time.monotonic() - cycle_started
        time.sleep(max(1, INTERVAL_SECONDS - elapsed))


if __name__ == '__main__':
    main()

