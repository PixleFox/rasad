#!/usr/bin/env python3
import json
import os
import re
import ssl
import subprocess
import time
import urllib.request
from datetime import datetime, timezone

from db import connect as database_connect

DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
KEY_PATH = os.getenv('BRSAPI_KEY_PATH', '/opt/rasad/brsapi_key')
TGJU_USD_URL = ('https://api.tgju.org/v1/market/indicator/summary-table-data/'
                'price_dollar_rl?lang=fa&order_dir=desc&start=0&length=1&draw=1')
TGJU_GOLD_INDICATORS = {
    'XAUUSD': ('ons', 'انس طلا', 'دلار', 1),
    'XAGUSD': ('silver', 'انس نقره', 'دلار', 1),
    'IR_GOLD_18K': ('geram18', 'طلای 18 عیار', 'تومان', 10),
    'IR_COIN_EMAMI': ('sekee', 'سکه امامی', 'تومان', 10),
    'IR_COIN_BAHAR': ('sekeb', 'سکه بهار آزادی', 'تومان', 10),
    'IR_COIN_HALF': ('nim', 'نیم سکه', 'تومان', 10),
    'IR_COIN_QUARTER': ('rob', 'ربع سکه', 'تومان', 10),
    'IR_COIN_1G': ('gerami', 'سکه یک گرمی', 'تومان', 10),
}


def load_key():
    key = os.getenv('BRSAPI_KEY', '').strip()
    if key:
        return key
    with open(KEY_PATH, encoding='utf-8') as key_file:
        return key_file.read().strip()


def fetch_tgju_payload(url):
    last_error = None
    for attempt in range(3):
        try:
            raw = subprocess.check_output([
                '/usr/bin/curl', '-ksS', '--connect-timeout', '8', '--max-time', '20',
                '-H', 'User-Agent: Mozilla/5.0 (Rasad data service)', url,
            ], timeout=25)
            return json.loads(raw)
        except Exception as error:
            last_error = error
            if attempt < 2:
                time.sleep(2 * (attempt + 1))
    raise last_error


def fetch_tgju_usd():
    return fetch_tgju_profile('USD', 'price_dollar_rl', 'دلار', 'تومان', 10)


def tgju_quote_clock(raw):
    # This row often contains only a clock. A human-readable source clock does
    # not establish that it belongs to the collector's current date.
    page = raw.decode('utf-8', errors='replace').translate(str.maketrans(
        '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'))
    row = re.search(r'زمان ثبت آخرین نرخ\s*</td>\s*<td[^>]*>([^<]*)</td>', page)
    if not row:
        return None, None
    text = row.group(1).strip()
    d = re.search(r'(?<!\d)(14\d{2}/\d{2}/\d{2}|20\d{2}[-/]\d{2}[-/]\d{2})(?!\d)', text)
    t = re.search(r'(?<!\d)([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?!\d)', text)
    return d.group(0) if d else None, t.group(0) if t else None



# TGJU public live feed supplies a per-instrument timestamp; a page clock
# alone is not evidence of the quote date. Use the structured quote first.
from zoneinfo import ZoneInfo
from functools import lru_cache
import math
_TGJU_ZONE = ZoneInfo('Asia/Tehran')

@lru_cache(maxsize=1)
def fetch_tgju_live_feed():
    for host in ('call1', 'call4'):
        try:
            raw = subprocess.check_output(['/usr/bin/curl','-fsS','--connect-timeout','6','--max-time','14',
                '-H','User-Agent: Mozilla/5.0 (Rasad data service)',
                'https://'+host+'.tgju.org/ajax.json'], timeout=17)
            data = json.loads(raw).get('current')
            if isinstance(data, dict) and data:
                return data
        except Exception:
            continue
    return {}

def parse_tgju_live_quote(symbol, slug, name, unit, divisor, row, now=None):
    if not isinstance(row, dict):
        raise ValueError('missing dated TGJU quote')
    raw = str(row.get('p','')).replace(',', '').strip()
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', raw):
        raise ValueError('invalid TGJU price')
    price = float(raw) / divisor
    ts = str(row.get('ts',''))
    if not re.fullmatch(r'20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}', ts):
        raise ValueError('missing TGJU instrument timestamp')
    observed = datetime.fromisoformat(ts).replace(tzinfo=_TGJU_ZONE)
    now = now or datetime.now(timezone.utc)
    if not math.isfinite(price) or price <= 0 or observed.astimezone(timezone.utc)>now:
        raise ValueError('invalid or future TGJU quote')
    if row.get('t_en') and re.fullmatch(r'\d{2}:\d{2}:\d{2}', str(row['t_en'])) and row['t_en'] != observed.strftime('%H:%M:%S'):
        raise ValueError('inconsistent TGJU instrument timestamp')
    return {'symbol':symbol,'name':name,'price':price,'unit':unit,
        'date':observed.date().isoformat(),'time':observed.strftime('%H:%M:%S'),
        'time_unix':int(observed.timestamp())}

def fetch_tgju_profile(symbol, slug, name, unit, divisor):
    try:
        return parse_tgju_live_quote(symbol, slug, name, unit, divisor, fetch_tgju_live_feed().get(slug))
    except (ValueError, TypeError, OverflowError):
        pass
    raw = subprocess.check_output([
        '/usr/bin/curl', '-4', '-ksS', '--connect-timeout', '8', '--max-time', '25',
        '-H', 'User-Agent: Mozilla/5.0 (Rasad data service)',
        f'https://www.tgju.org/profile/{slug}',
    ], timeout=30)
    match = re.search(rb'data-col="info\.last_trade\.PDrCotVal"[^>]*>([^<]+)', raw)
    if not match:
        raise ValueError(f'TGJU profile price not found: {symbol}')
    price = float(re.sub(r'[^0-9.]', '', match.group(1).decode('utf-8'))) / divisor
    if price <= 0:
        raise ValueError(f'invalid TGJU profile price: {symbol}')
    quote_date, quote_time = tgju_quote_clock(raw)
    return {
        'symbol': symbol, 'name': name, 'price': price, 'unit': unit,
        'date': quote_date, 'time': quote_time, 'time_unix': None,
    }


def parse_tgju_gold_row(symbol, row):
    _, name, unit, divisor = TGJU_GOLD_INDICATORS[symbol]
    raw_price = float(re.sub(r'[^0-9.]', '', str(row[0])))
    price = raw_price / divisor
    if price <= 0:
        raise ValueError(f'invalid TGJU market price: {symbol}')
    source_date = row[7] if len(row) > 7 else None
    if not re.fullmatch(r'14\d{2}/\d{2}/\d{2}', str(source_date or '')):
        source_date = row[6] if len(row) > 6 else source_date
    return {
        'symbol': symbol, 'name': name, 'price': price, 'unit': unit,
        'date': source_date, 'time': None, 'time_unix': None,
    }


def fetch_tgju_gold_prices(symbols=None):
    prices = {}
    wanted = set(symbols or TGJU_GOLD_INDICATORS)
    for symbol, (slug, _, _, _) in TGJU_GOLD_INDICATORS.items():
        if symbol not in wanted:
            continue
        try:
            _, name, unit, divisor = TGJU_GOLD_INDICATORS[symbol]
            prices[symbol] = fetch_tgju_profile(symbol, slug, name, unit, divisor)
        except Exception:
            continue
    return prices


def latest_cached_prices():
    """Return last valid values so a provider outage never stores zeroes."""
    cached = {}
    try:
        with database_connect(DB_PATH) as db:
            usd = db.execute('''
              SELECT price_toman, source_date, source_time, source_timestamp
              FROM exchange_rates WHERE symbol='USD'
              ORDER BY fetched_at DESC LIMIT 1
            ''').fetchone()
            if usd:
                cached['USD'] = {
                    'symbol': 'USD', 'name': 'دلار', 'price': float(usd['price_toman']),
                    'unit': 'تومان', 'date': usd['source_date'],
                    'time': usd['source_time'], 'time_unix': usd['source_timestamp'],
                }
            for symbol in TGJU_GOLD_INDICATORS:
                row = db.execute('''
                  SELECT name, price, unit, source_date, source_time, source_timestamp
                  FROM gold_market_prices WHERE symbol=?
                  ORDER BY fetched_at DESC LIMIT 1
                ''', (symbol,)).fetchone()
                if row:
                    cached[symbol] = {
                        'symbol': symbol, 'name': row['name'], 'price': float(row['price']),
                        'unit': row['unit'], 'date': row['source_date'],
                        'time': row['source_time'], 'time_unix': row['source_timestamp'],
                    }
    except Exception:
        return {}
    return cached


def main():
    url = f'https://api.brsapi.ir/Market/Gold_Currency.php?key={load_key()}'
    request = urllib.request.Request(url, headers={'User-Agent': 'Rasad/1.0'})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            payload = json.load(response)
    except Exception:
        payload = {}
    cached_prices = latest_cached_prices()
    fallback_symbols = []
    tgju_available = True
    usd = next(
        (item for item in payload.get('currency', []) if item.get('symbol') == 'USD'),
        None,
    )
    if not usd or float(usd.get('price') or 0) <= 0:
        try:
            usd = fetch_tgju_usd()
        except Exception:
            usd = cached_prices.get('USD')
            fallback_symbols.append('USD')
            tgju_available = False
    if not usd:
        raise ValueError('USD rate is unavailable from live providers and cache')
    price = float(usd['price'])
    if price <= 0 or usd.get('unit') != 'تومان':
        raise ValueError('invalid USD rate')

    now = datetime.now(timezone.utc).isoformat()
    with database_connect(DB_PATH) as db:
        db.execute('''
          CREATE TABLE IF NOT EXISTS exchange_rates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            symbol TEXT NOT NULL,
            price_toman REAL NOT NULL,
            source_date TEXT,
            source_time TEXT,
            source_timestamp INTEGER,
            fetched_at TEXT NOT NULL
          )
        ''')
        db.execute('CREATE INDEX IF NOT EXISTS exchange_rates_symbol_fetched_idx ON exchange_rates(symbol, fetched_at DESC)')
        if 'USD' not in fallback_symbols:
            db.execute('''
              INSERT INTO exchange_rates(symbol, price_toman, source_date, source_time, source_timestamp, fetched_at)
              VALUES (?, ?, ?, ?, ?, ?)
            ''', ('USD', price, usd.get('date'), usd.get('time'), usd.get('time_unix'), now))
        db.execute('''
          CREATE TABLE IF NOT EXISTS gold_market_prices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            symbol TEXT NOT NULL,
            name TEXT,
            price REAL NOT NULL,
            unit TEXT NOT NULL,
            source_date TEXT,
            source_time TEXT,
            source_timestamp INTEGER,
            fetched_at TEXT NOT NULL
          )
        ''')
        db.execute('CREATE INDEX IF NOT EXISTS gold_market_prices_symbol_fetched_idx ON gold_market_prices(symbol, fetched_at DESC)')
        required_symbols = {
            'XAUUSD', 'XAGUSD', 'USD', 'IR_GOLD_18K', 'IR_COIN_BAHAR',
            'IR_COIN_EMAMI', 'IR_COIN_HALF', 'IR_COIN_QUARTER', 'IR_COIN_1G',
        }
        selected = {
            item.get('symbol'): item
            for item in [*(payload.get('gold') or []), *(payload.get('currency') or [])]
            if item.get('symbol') in required_symbols and float(item.get('price') or 0) > 0
        }
        selected['USD'] = usd
        missing = required_symbols - set(selected)
        if missing and tgju_available:
            tgju_gold = fetch_tgju_gold_prices(missing)
            selected.update({symbol: tgju_gold[symbol] for symbol in missing if symbol in tgju_gold})
            missing = required_symbols - set(selected)
        if missing:
            cached_fill = {symbol: cached_prices[symbol] for symbol in missing if symbol in cached_prices}
            selected.update(cached_fill)
            fallback_symbols.extend(cached_fill)
            missing = required_symbols - set(selected)
        if missing:
            raise ValueError(f'missing gold market prices: {sorted(missing)}')
        for symbol, item in selected.items():
            if symbol in fallback_symbols:
                continue  # Do not promote an old quote to a fresh observation.
            item_price = float(item['price'])
            if item_price <= 0:
                raise ValueError(f'invalid market price: {symbol}')
            db.execute('''
              INSERT INTO gold_market_prices
                (symbol, name, price, unit, source_date, source_time, source_timestamp, fetched_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                symbol, item.get('name'), item_price, item.get('unit') or '',
                item.get('date'), item.get('time'), item.get('time_unix'), now,
            ))
    print(json.dumps({
        'symbol': 'USD', 'priceToman': price,
        'goldSymbolsStored': len(set(selected) - set(fallback_symbols)), 'missingGoldSymbols': sorted(missing),
        'cachedFallbackSymbols': sorted(set(fallback_symbols)),
        'fetchedAt': now,
    }))


if __name__ == '__main__':
    main()
