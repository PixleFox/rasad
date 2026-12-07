#!/usr/bin/env python3
"""Download and extract one monthly Codal portfolio report per configured fund."""

from __future__ import annotations

import argparse
import json
from datetime import date
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from codal_gold_portfolio import collect_fund, load_cached_fund, write_outputs
from gold_portfolio_store import store_payload as store_gold_payload
from silver_portfolio_store import store_payload as store_silver_payload


def gregorian_to_jalali(gy: int, gm: int, gd: int) -> tuple[int, int, int]:
    g_days = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = gy + 1 if gm > 2 else gy
    days = 355666 + 365 * gy + (gy2 + 3) // 4 - (gy2 + 99) // 100 + (gy2 + 399) // 400 + gd + g_days[gm - 1]
    jy = -1595 + 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    if days < 186:
        jm, jd = 1 + days // 31, 1 + days % 31
    else:
        jm, jd = 7 + (days - 186) // 30, 1 + (days - 186) % 30
    return jy, jm, jd


def previous_jalali_month_end(today: date | None = None) -> str:
    jy, jm, _ = gregorian_to_jalali(*(today or date.today()).timetuple()[:3])
    if jm == 1:
        jy, jm = jy - 1, 12
    else:
        jm -= 1
    day = 31 if jm <= 6 else 30
    return f'{jy:04d}/{jm:02d}/{day:02d}'


def needs_exact_retry(cached: dict | None, end_date: str) -> bool:
    return not bool(
        cached
        and cached.get('reportEndDate') == end_date
        and not cached.get('isDateFallback')
    )


def main() -> None:
    parser = argparse.ArgumentParser(description='Extract monthly gold-fund holdings from Codal XLSX attachments')
    parser.add_argument('--end-date', help='Jalali report end date; default is the previous Jalali month end')
    parser.add_argument('--funds', default='server/gold_funds.json', help='Fund registry JSON')
    parser.add_argument('--output-dir', default='var/gold-portfolios', help='JSON/CSV output directory')
    parser.add_argument('--raw-dir', default='var/gold-portfolios/raw', help='Raw Codal XLSX archive directory')
    parser.add_argument('--search-cache-dir', default='', help='Codal search cache; default is <output-dir>/search-cache')
    parser.add_argument('--workers', type=int, default=1, help='Kept for compatibility; Codal requests are always serialized')
    parser.add_argument('--limit', type=int, default=0, help='Optional test limit; 0 means all funds')
    parser.add_argument('--refresh', action='store_true', help='Ignore archived raw files and query Codal again')
    parser.add_argument('--retry-incomplete', action='store_true', help='Recheck only funds without an exact report for this month')
    parser.add_argument('--offline', action='store_true', help='Use archived raw files only; do not contact Codal')
    parser.add_argument('--db', default='', help='Optional SQLite database path for historical persistence')
    parser.add_argument('--asset-kind', choices=('gold', 'silver'), default='gold')
    parser.add_argument('--output-prefix', default='gold-portfolios')
    args = parser.parse_args()
    args.end_date = args.end_date or previous_jalali_month_end()

    funds_path = Path(args.funds)
    funds = json.loads(funds_path.read_text(encoding='utf-8'))
    if args.limit > 0:
        funds = funds[:args.limit]

    raw_dir = Path(args.raw_dir) / args.end_date.replace('/', '-')
    search_cache_dir = Path(args.search_cache_dir) if args.search_cache_dir else Path(args.output_dir) / 'search-cache'
    results = [None] * len(funds)
    pending = []
    for index, fund in enumerate(funds):
        cached = None if args.refresh else load_cached_fund(fund, args.end_date, raw_dir)
        retry_cached = cached if args.retry_incomplete and needs_exact_retry(cached, args.end_date) else None
        if cached is None or retry_cached is not None:
            if args.offline:
                results[index] = cached or {
                    'fundId': str(fund.get('id') or ''),
                    'symbol': fund.get('symbol') or '',
                    'fundName': fund.get('name') or '',
                    'requestedReportEndDate': args.end_date,
                    'reportEndDate': None,
                    'isDateFallback': False,
                    'status': 'review',
                    'statusDetail': 'فایل خام بایگانی‌شده موجود نیست؛ دریافت از کدال لازم است',
                }
            else:
                pending.append((index, fund, retry_cached))
        else:
            results[index] = cached
            print(json.dumps({
                'symbol': cached.get('symbol') or cached.get('fundName'),
                'status': cached.get('status'),
                'detail': cached.get('statusDetail'),
            }, ensure_ascii=False), flush=True)
    with ThreadPoolExecutor(max_workers=1) as pool:
        futures = {
            pool.submit(
                collect_fund,
                fund,
                args.end_date,
                raw_dir,
                search_cache_dir,
                bool(args.retry_incomplete),
                not bool(args.retry_incomplete),
            ): (index, cached)
            for index, fund, cached in pending
        }
        for future in as_completed(futures):
            index, cached = futures[future]
            refreshed = future.result()
            results[index] = cached if cached is not None and refreshed.get('status') != 'ok' else refreshed
            result = results[index]
            print(json.dumps({
                'symbol': result.get('symbol') or result.get('fundName'),
                'status': result.get('status'),
                'detail': (
                    f"گزارش دقیق جدید پیدا نشد؛ گزارش {cached.get('reportEndDate')} حفظ شد"
                    if cached is not None and refreshed.get('status') != 'ok'
                    else result.get('statusDetail')
                ),
            }, ensure_ascii=False), flush=True)

    json_path, csv_path = write_outputs(results, Path(args.output_dir), args.end_date, args.output_prefix)
    stored = {'storedCount': 0}
    if args.db:
        store = store_silver_payload if args.asset_kind == 'silver' else store_gold_payload
        stored = store(args.db, json.loads(json_path.read_text(encoding='utf-8')))
    summary = {
        'ok': all(result.get('status') == 'ok' for result in results),
        'fundCount': len(results),
        'okCount': sum(result.get('status') == 'ok' for result in results),
        'reviewCount': sum(result.get('status') != 'ok' for result in results),
        'json': str(json_path),
        'csv': str(csv_path),
        **stored,
    }
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
