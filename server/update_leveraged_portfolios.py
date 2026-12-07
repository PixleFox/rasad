#!/usr/bin/env python3
"""Extract and persist monthly holdings for all configured leveraged funds."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from codal_leveraged_portfolio import collect_fund, load_cached_fund, write_outputs
from leveraged_portfolio_store import store_payload
from update_gold_portfolios import needs_exact_retry, previous_jalali_month_end


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--end-date')
    parser.add_argument('--funds', default='server/leveraged_funds.json')
    parser.add_argument('--output-dir', default='var/leveraged-portfolios')
    parser.add_argument('--raw-dir', default='var/leveraged-portfolios/raw')
    parser.add_argument('--search-cache-dir', default='')
    parser.add_argument('--limit', type=int, default=0)
    parser.add_argument('--refresh', action='store_true')
    parser.add_argument('--retry-incomplete', action='store_true')
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--db', default='')
    args = parser.parse_args()
    args.end_date = args.end_date or previous_jalali_month_end()
    funds = json.loads(Path(args.funds).read_text(encoding='utf-8'))
    if args.limit:
        funds = funds[:args.limit]
    raw_dir = Path(args.raw_dir) / args.end_date.replace('/', '-')
    search_cache = Path(args.search_cache_dir) if args.search_cache_dir else Path(args.output_dir) / 'search-cache'
    results = []
    for fund in funds:
        cached = None if args.refresh else load_cached_fund(fund, args.end_date, raw_dir)
        should_retry = bool(args.retry_incomplete and needs_exact_retry(cached, args.end_date))
        result = None if should_retry else cached
        if result is None and args.offline:
            result = cached or {
                'fundId': str(fund.get('id') or ''), 'symbol': fund.get('symbol') or '', 'fundName': fund.get('name') or '',
                'requestedReportEndDate': args.end_date, 'reportEndDate': None, 'isDateFallback': False,
                'status': 'review', 'statusDetail': 'فایل خام بایگانی‌شده موجود نیست؛ دریافت از کدال لازم است',
            }
        elif result is None:
            refreshed = collect_fund(
                fund,
                args.end_date,
                raw_dir,
                search_cache,
                refresh_search_cache=should_retry,
                allow_date_fallback=not should_retry,
            )
            result = cached if cached is not None and refreshed.get('status') != 'ok' else refreshed
        results.append(result)
        print(json.dumps({
            'symbol': result.get('symbol'),
            'status': result.get('status'),
            'detail': (
                f"گزارش دقیق جدید پیدا نشد؛ گزارش {cached.get('reportEndDate')} حفظ شد"
                if should_retry and cached is not None and result is cached
                else result.get('statusDetail')
            ),
        }, ensure_ascii=False), flush=True)
    json_path, csv_path = write_outputs(results, Path(args.output_dir), args.end_date)
    stored = store_payload(args.db, json.loads(json_path.read_text(encoding='utf-8'))) if args.db else {'storedFundCount': 0, 'storedHoldingCount': 0}
    print(json.dumps({
        'ok': all(row.get('status') == 'ok' for row in results), 'fundCount': len(results),
        'okCount': sum(row.get('status') == 'ok' for row in results),
        'reviewCount': sum(row.get('status') != 'ok' for row in results),
        'json': str(json_path), 'csv': str(csv_path), **stored,
    }, ensure_ascii=False))


if __name__ == '__main__':
    main()
