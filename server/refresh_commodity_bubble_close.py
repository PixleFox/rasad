#!/usr/bin/env python3
"""Capture last trades and late redemption NAV for listed commodity funds."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
import re

from commodity_bubble_quotes import observation, ensure_pair_schema, archive_verified_pair
from db import connect
from market_hours import TEHRAN
from source_gateway import get_tsetmc_json


PATHS = ('ClosingPrice/GetClosingPriceInfo', 'Fund/GetETFByInsCode')


def commodity_codes(db):
    rows = db.execute("""SELECT ins_code FROM fund_master
      WHERE status='active' AND fund_type=5 AND trade_method='Negotiable'
        AND ins_code IS NOT NULL AND ins_code!='' ORDER BY ins_code""").fetchall()
    return tuple(dict.fromkeys(str(row['ins_code']) for row in rows
                              if re.fullmatch(r'[0-9]{5,24}', str(row['ins_code']))))


def fetch_pair(code, day):
    try:
        with connect() as db:
            (price, _, price_cache), (nav, _, nav_cache) = [
                get_tsetmc_json(db, f'{path}/{code}', ttl_seconds=15) for path in PATHS]
            obs = observation(price, nav, day)
            archive_verified_pair(db, code, obs, datetime.now(TEHRAN).isoformat())
        return {
            'insCode': code,
            'marketPriceDate': obs.get('marketPriceDate'),
            'marketNavDate': obs.get('marketNavDate'),
            'datedToday': obs.get('marketBubbleStatus') == 'dated' and obs.get('marketPriceDate') == day.isoformat(),
            'staleTransport': 'stale-cache' in (price_cache, nav_cache),
        }
    except Exception as exc:
        return {'insCode': code, 'error': type(exc).__name__, 'datedToday': False, 'staleTransport': False}


def run(day):
    with connect() as db:
        ensure_pair_schema(db)
        codes = commodity_codes(db)
    if not codes:
        raise RuntimeError('No active tradable commodity funds in the registry')
    with ThreadPoolExecutor(max_workers=6) as pool:
        rows = list(pool.map(lambda code: fetch_pair(code, day), codes))
    return {
        'date': day.isoformat(),
        'tracked': len(rows),
        'sameSessionPairs': sum(row['datedToday'] for row in rows),
        'staleTransport': sum(row['staleTransport'] for row in rows),
        'failed': [row for row in rows if 'error' in row],
    }


def main():
    result = run(datetime.now(TEHRAN).date())
    print(json.dumps(result, ensure_ascii=False), flush=True)
    if result['sameSessionPairs'] == 0:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
