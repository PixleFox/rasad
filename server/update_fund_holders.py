#!/usr/bin/env python3
"""Collect TSETMC published unit-holder snapshots and export read-only data for Rasad."""
import argparse
import json
import re
import sqlite3
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

SOURCE = 'https://cdn.tsetmc.com/api/'
CATALOG = 'https://ra100.ir/api/funds/list'
NAME_TRANSLATION = str.maketrans('يىك', 'ییک')
ROOT = Path(__file__).resolve().parent.parent


def fetch(url):
    command = ['curl', '-fsSL', '--max-time', '10']
    if url.startswith(SOURCE):
        command += ['-A', 'Mozilla/5.0', '-e', 'https://www.tsetmc.com/']
    else:
        command += ['--retry', '2']
    result = subprocess.run([*command, url], capture_output=True)
    if result.returncode:
        raise OSError(f'curl exited with {result.returncode}')
    return json.loads(result.stdout)


def normalize_name(name):
    return ' '.join(name.translate(NAME_TRANSLATION).split()).strip(' -')


def classify(name):
    if re.search(r'کد\s*رزرو|^PRX', name, re.I):
        return 'special'
    if re.search(r'شرکت|صندوق|بانک|بیمه|مؤسسه|موسسه|سازمان|^کارگزاری|^تأمین سرمایه|^تامین سرمایه|^سبدگردان', name):
        return 'legal'
    return 'unknown'


def extract_snapshots(payload, through):
    grouped = {}
    for row in payload['shareShareholder']:
        day = int(row['dEven'])
        if not 20000101 <= day <= through:
            continue
        name = normalize_name(row['shareHolderName'] or '')
        if not name:
            continue
        holder_id = int(row['shareHolderID'] or 0)
        key = f'id:{holder_id}' if holder_id else f'name:{name}'
        holders = grouped.setdefault(day, {})
        units, percent = holders.get(key, [name, 0, 0])[1:]
        holders[key] = [name, units + int(row['numberOfShares']), round(percent + float(row['perOfShares']), 6)]
    return grouped


def collect(fund, args, through, cached_days):
    code = fund['code']
    snapshots = {}
    errors = 0
    try:
        price = fetch(f'{SOURCE}ClosingPrice/GetClosingPriceDailyList/{code}/{args.days}')
        prices = {int(row['dEven']): float(row['pClosing']) for row in price['closingPriceDaily']
                  if int(row['dEven']) <= through and float(row.get('pClosing') or 0) > 0}
    except (OSError, ValueError, KeyError):
        return code, {}, {}, 1
    for day in sorted(prices):
        if day in snapshots or day in cached_days:
            continue
        try:
            grouped = extract_snapshots(fetch(f'{SOURCE}Shareholder/{code}/{day}'), through)
            snapshots.update(grouped)
        except (OSError, ValueError, KeyError):
            errors += 1
    return code, prices, snapshots, errors


def write_json(file, data):
    temporary = file.with_suffix('.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    temporary.replace(file)


def refresh_market_maker_directory(output):
    """Publish current TSETMC names keyed by the fund's registration number."""
    directory = {}
    rows = fetch(f'{SOURCE}Fund/GetFunds/11')['funds']
    if not isinstance(rows, list):
        raise ValueError('Invalid TSETMC market maker directory')
    for row in rows:
        if not isinstance(row, dict):
            continue
        reg_no = row.get('regNo')
        name = str(row.get('mfName') or '').strip()
        date = str(row.get('recordDate') or '')[:10]
        if not isinstance(reg_no, (int, float)) or not float(reg_no).is_integer() or reg_no <= 0 or not name:
            continue
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', date):
            continue
        reg_no = str(int(reg_no))
        if reg_no not in directory or date > directory[reg_no]['dataDate']:
            directory[reg_no] = {'regNo': reg_no, 'name': name, 'manager': str(row.get('manager') or '').strip(), 'dataDate': date}
    if not directory:
        raise ValueError('TSETMC returned no market maker records')
    output.mkdir(parents=True, exist_ok=True)
    write_json(output / 'market-makers.json', list(directory.values()))
    return len(directory)


def market_rows(code, dates, snapshots, prices):
    def value(units, price):
        return round(units * price / 1e10, 6) if units is not None and price else None

    latest = next(day for day in dates if day in snapshots)
    for key, (_, units, ownership) in snapshots[latest].items():
        yield 'holdings', [latest, code, key, 'holding', None, value(units, prices.get(latest)), None, ownership, None]

    for day, prior_day in zip(dates, dates[1:]):
        current, prior = snapshots.get(day), snapshots.get(prior_day)
        if current is None or prior is None:
            continue
        price, prior_price = prices.get(day), prices.get(prior_day)
        for key in current.keys() | prior.keys():
            after, before = current.get(key), prior.get(key)
            units = after[1] - before[1] if after and before else None
            percent = round(after[2] - before[2], 6) if after and before else None
            if units == 0 and percent == 0:
                continue
            event = 'enter' if not before else 'exit' if not after else 'up' if units > 0 else 'down' if units < 0 else 'percent'
            yield str(day)[:6], [
                day, code, key, event, value(before[1], prior_price) if before else None,
                value(after[1], price) if after else None, 0 if units == 0 else value(units, price),
                after[2] if after else None, percent,
            ]


def export_data(db, output):
    output.mkdir(parents=True, exist_ok=True)
    funds, holders, market = [], {}, {}
    for code, symbol, name, category, dates_json in db.execute('SELECT * FROM funds ORDER BY symbol'):
        rows = list(db.execute('SELECT day, holders FROM snapshots WHERE fund = ? ORDER BY day DESC', (code,)))
        if not rows:
            continue
        snapshots = {day: json.loads(raw) for day, raw in rows}
        dates = sorted(set(json.loads(dates_json)) | snapshots.keys(), reverse=True)
        prices = dict(db.execute('SELECT day, closing FROM prices WHERE fund = ?', (code,)))
        write_json(output / f'{code}.json', {'days': dates, 'snapshots': snapshots, 'prices': prices})
        for bucket, row in market_rows(code, dates, snapshots, prices):
            market.setdefault(bucket, []).append(row)
        funds.append({'code': code, 'symbol': symbol, 'name': name, 'category': category, 'count': len(rows), 'latest': rows[0][0], 'earliest': rows[-1][0]})
        for snapshot in snapshots.values():
            for key, (label, _, _) in snapshot.items():
                if key not in holders:
                    holders[key] = {'name': label, 'kind': classify(label), 'codes': set()}
                holders[key]['codes'].add(code)
    for holder in holders.values():
        holder['codes'] = sorted(holder['codes'])
    for bucket, rows in market.items():
        write_json(output / f'market-{bucket}.json', rows)
    months = sorted(bucket for bucket in market if bucket != 'holdings')
    write_json(output / 'index.json', {'funds': funds, 'holders': holders, 'marketMonths': months})
    return len(funds), len(holders)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, default=ROOT / 'var' / 'fund-holders.sqlite')
    parser.add_argument('--output', type=Path, default=ROOT / 'public' / 'fund-holders-data')
    parser.add_argument('--through', type=int, default=int(datetime.now(ZoneInfo('Asia/Tehran')).strftime('%Y%m%d')))
    parser.add_argument('--days', type=int, default=12, help='Number of published price dates to inspect per symbol')
    parser.add_argument('--workers', type=int, default=6)
    parser.add_argument('--symbols', nargs='+', help='Collect only these symbols')
    args = parser.parse_args()
    through = args.through
    iso = datetime.strptime(str(through), '%Y%m%d').date().isoformat()
    funds = {}
    for row in fetch(f'{CATALOG}?date={iso}')['items']:
        code = str(row.get('insCode') or '')
        symbol = row.get('symbol')
        if not code.isascii() or not code.isdigit() or not symbol or (args.symbols and symbol not in args.symbols):
            continue
        funds[code] = {'code': code, 'symbol': symbol, 'name': row['name'], 'category': row.get('type')}
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(args.db, timeout=30) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS funds (code TEXT PRIMARY KEY, symbol TEXT, name TEXT, category INTEGER, dates TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS snapshots (fund TEXT NOT NULL, day INTEGER NOT NULL, holders TEXT NOT NULL, PRIMARY KEY (fund, day));
        CREATE TABLE IF NOT EXISTS prices (fund TEXT NOT NULL, day INTEGER NOT NULL, closing REAL NOT NULL, PRIMARY KEY (fund, day));
        """)
        jobs = []
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for code, fund in funds.items():
                cached = {row[0] for row in db.execute('SELECT day FROM snapshots WHERE fund = ?', (code,))}
                jobs.append(pool.submit(collect, fund, args, through, cached))
            errors = 0
            for job in as_completed(jobs):
                code, prices, snapshots, failures = job.result()
                errors += failures
                if not prices:
                    continue
                fund = funds[code]
                prior = db.execute('SELECT dates FROM funds WHERE code = ?', (code,)).fetchone()
                dates = sorted(prices.keys() | set(json.loads(prior[0]) if prior else []))
                db.execute('INSERT OR REPLACE INTO funds VALUES (?, ?, ?, ?, ?)', (code, fund['symbol'], fund['name'], fund['category'], json.dumps(dates)))
                db.executemany('INSERT OR REPLACE INTO snapshots VALUES (?, ?, ?)', [(code, day, json.dumps(holders, ensure_ascii=False)) for day, holders in snapshots.items()])
                db.executemany('INSERT OR REPLACE INTO prices VALUES (?, ?, ?)', [(code, day, closing) for day, closing in prices.items()])
                db.commit()
    with sqlite3.connect(args.db) as db:
        fund_count, holder_count = export_data(db, args.output)
        print(f'{fund_count} funds, {holder_count} holder labels, {db.execute("SELECT COUNT(*) FROM snapshots").fetchone()[0]} snapshots, {errors} failed requests', flush=True)
        if not fund_count:
            raise SystemExit('No TSETMC snapshots available')
    if not args.symbols:
        try:
            count = refresh_market_maker_directory(args.output)
            print(f'{count} market maker funds in TSETMC directory', flush=True)
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f'Market maker directory refresh failed; kept previous file: {error}', flush=True)


if __name__ == '__main__':
    main()
