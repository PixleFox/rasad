#!/usr/bin/env python3
import json
import os
import ssl
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from db import connect as database_connect, is_postgres
from market_benchmark_store import ensure_schema

DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
KEY_PATH = Path(os.getenv('BRSAPI_KEY_PATH', '/opt/rasad/brsapi_key'))
BASELINE_PATH = Path(__file__).with_name('market_benchmark_baseline.json')
BRSAPI_URL = 'https://api.brsapi.ir/Market/Gold_Currency.php?key={key}'
TSETMC_INDEX_URL = 'https://cdn.tsetmc.com/api/Index/GetIndexB2History/32097828799138957'
USER_AGENT = 'Rasad/1.0 (+https://ra100.ir)'


def fetch_current():
    """Timestamped positive quotes, in the exact units used by history."""
    from update_exchange_rate import fetch_tgju_live_feed, parse_tgju_live_quote
    from zoneinfo import ZoneInfo
    feed = fetch_tgju_live_feed()
    now = datetime.now(timezone.utc)
    specs = {
        'USD': ('price_dollar_rl', 'دلار آزاد', 'ریال', 1),
        'GOLD18': ('geram18', 'طلای ۱۸ عیار', 'ریال/گرم', 1),
        'BTCUSD': ('crypto-bitcoin', 'بیت‌کوین', 'USD', 1),
    }
    result = {}
    for asset, (slug, name, unit, divisor) in specs.items():
        q = parse_tgju_live_quote(asset, slug, name, unit, divisor, feed.get(slug), now)
        if now.timestamp() - q['time_unix'] > 36 * 3600:
            raise ValueError(f'stale market benchmark quote: {asset}')
        result[asset] = q
    dates = {q['date'] for q in result.values()}
    if len(dates) != 1:
        raise ValueError('market benchmark quotes do not share a source date')
    return result


def fetch_stock_index_history():
    request = urllib.request.Request(TSETMC_INDEX_URL, headers={'User-Agent': 'Mozilla/5.0 Rasad/1.0', 'Accept': 'application/json'})
    with urllib.request.urlopen(request, timeout=45, context=ssl.create_default_context()) as response:
        rows = json.loads(response.read().decode('utf-8')).get('indexB2', [])
    history = []
    for row in rows:
        raw_date = str(row.get('dEven') or '')
        price = float(row.get('xNivInuClMresIbs') or 0)
        if len(raw_date) == 8 and price > 0:
            history.append({'date': f'{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:]}', 'price': price})
    if not history:
        raise ValueError('TSETMC index history unavailable')
    return history


def seed_history(db, stored_at):
    baseline = json.loads(BASELINE_PATH.read_text(encoding='utf-8'))
    metadata = {
        'USD': ('ریال', 'TGJU'),
        'GOLD18': ('ریال/گرم', 'TGJU'),
        'BTCUSD': ('USD', 'CoinGecko'),
    }
    for asset, rows in baseline['series'].items():
        unit, source_name = metadata[asset]
        source_url = baseline['sources'][asset]
        db.executemany('''
          INSERT INTO market_price_history
            (asset, price_date, price, unit, source_name, source_url, stored_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(asset, price_date, source_name) DO NOTHING
        ''', [(asset, row['date'], row['price'], unit, source_name, source_url, stored_at) for row in rows])


def store_stock_index_history(db, rows, stored_at):
    db.executemany('''
      INSERT INTO market_price_history
        (asset, price_date, price, unit, source_name, source_url, stored_at)
      VALUES ('TEDPIX', ?, ?, 'واحد', 'TSETMC', ?, ?)
      ON CONFLICT(asset, price_date, source_name) DO UPDATE SET
        price=excluded.price, stored_at=excluded.stored_at
    ''', [(row['date'], row['price'], TSETMC_INDEX_URL, stored_at) for row in rows])


def closest_start(db, asset, target_date):
    if is_postgres(db):
        row = db.execute('''
          SELECT price_date, price, source_name, source_url
          FROM market_price_history
          WHERE asset = ? AND price > 0 AND ABS(price_date::date - ?::date) <= 7
          ORDER BY ABS(price_date::date - ?::date), price_date DESC LIMIT 1
        ''', (asset, target_date, target_date)).fetchone()
    else:
        row = db.execute('''
          SELECT price_date, price, source_name, source_url
          FROM market_price_history
          WHERE asset = ? AND price > 0 AND ABS(julianday(price_date) - julianday(?)) <= 7
          ORDER BY ABS(julianday(price_date) - julianday(?)), price_date DESC LIMIT 1
        ''', (asset, target_date, target_date)).fetchone()
    if not row:
        raise ValueError(f'no one-year baseline for {asset}')
    return dict(row)


def annual_return(start, end):
    if start <= 0 or end <= 0:
        raise ValueError('market prices must be positive')
    return (end / start - 1) * 100


def validate_return(name, value):
    if not -100 < value < 5000:
        raise ValueError(f'implausible annual return for {name}: {value}')


def main():
    now = datetime.now(timezone.utc)
    quotes = fetch_current()
    today = quotes['USD']['date']
    target = (datetime.fromisoformat(today).date() - timedelta(days=365)).isoformat()
    current = {asset: q['price'] for asset, q in quotes.items()}
    index_history = fetch_stock_index_history()
    current['TEDPIX'] = index_history[-1]['price']
    live_meta = {
        'USD': ('ریال', 'TGJU'),
        'GOLD18': ('ریال/گرم', 'TGJU'),
        'BTCUSD': ('USD', 'TGJU'),
        'TEDPIX': ('واحد', 'TSETMC'),
    }
    with database_connect(DB_PATH) as db:
        ensure_schema(db)
        seed_history(db, now.isoformat())
        store_stock_index_history(db, index_history, now.isoformat())
        for asset, price in current.items():
            unit, source = live_meta[asset]
            db.execute('''
              INSERT INTO market_price_history
                (asset, price_date, price, unit, source_name, source_url, stored_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(asset, price_date, source_name) DO UPDATE SET
                price=excluded.price, stored_at=excluded.stored_at
            ''', (asset, today if asset != 'TEDPIX' else index_history[-1]['date'], price, unit, source,
                  TSETMC_INDEX_URL if asset == 'TEDPIX' else {'USD': 'https://www.tgju.org/profile/price_dollar_rl', 'GOLD18': 'https://www.tgju.org/profile/geram18', 'BTCUSD': 'https://www.tgju.org/profile/crypto-bitcoin'}[asset], now.isoformat()))
        starts = {asset: closest_start(db, asset, target) for asset in current}
        usd_return = annual_return(starts['USD']['price'], current['USD'])
        gold_return = annual_return(starts['GOLD18']['price'], current['GOLD18'])
        btc_usd_return = annual_return(starts['BTCUSD']['price'], current['BTCUSD'])
        btc_toman_return = ((1 + btc_usd_return / 100) * (1 + usd_return / 100) - 1) * 100
        index_return = annual_return(starts['TEDPIX']['price'], current['TEDPIX'])
        for name, value in (('usd', usd_return), ('gold', gold_return), ('bitcoin_usd', btc_usd_return), ('bitcoin_toman', btc_toman_return), ('stock_index', index_return)):
            validate_return(name, value)
        sources = {
            'usd': {'name': starts['USD']['source_name'] + ' + TGJU', 'url': starts['USD']['source_url'], 'startDate': starts['USD']['price_date'], 'endDate': quotes['USD']['date'], 'endTime': quotes['USD']['time']},
            'gold': {'name': starts['GOLD18']['source_name'] + ' + TGJU', 'url': starts['GOLD18']['source_url'], 'startDate': starts['GOLD18']['price_date'], 'endDate': quotes['GOLD18']['date'], 'endTime': quotes['GOLD18']['time']},
            'bitcoin': {'name': starts['BTCUSD']['source_name'] + ' + TGJU', 'url': starts['BTCUSD']['source_url'], 'startDate': starts['BTCUSD']['price_date'], 'endDate': quotes['BTCUSD']['date'], 'endTime': quotes['BTCUSD']['time']},
            'stockIndex': {'name': 'TSETMC', 'url': TSETMC_INDEX_URL, 'startDate': starts['TEDPIX']['price_date'], 'endDate': index_history[-1]['date']},
        }
        period_start = max(item['price_date'] for item in starts.values())
        db.execute('''
          INSERT INTO market_benchmark_snapshots (
            period_start, period_end, usd_return_pct, gold_return_pct,
            bitcoin_usd_return_pct, bitcoin_toman_return_pct,
            usd_start, usd_end, gold_start, gold_end,
            bitcoin_usd_start, bitcoin_usd_end,
            index_return_pct, index_start, index_end, sources_json, fetched_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(period_end) DO UPDATE SET
            period_start=excluded.period_start, usd_return_pct=excluded.usd_return_pct,
            gold_return_pct=excluded.gold_return_pct,
            bitcoin_usd_return_pct=excluded.bitcoin_usd_return_pct,
            bitcoin_toman_return_pct=excluded.bitcoin_toman_return_pct,
            usd_start=excluded.usd_start, usd_end=excluded.usd_end,
            gold_start=excluded.gold_start, gold_end=excluded.gold_end,
            bitcoin_usd_start=excluded.bitcoin_usd_start,
            bitcoin_usd_end=excluded.bitcoin_usd_end,
            index_return_pct=excluded.index_return_pct,
            index_start=excluded.index_start, index_end=excluded.index_end,
            sources_json=excluded.sources_json, fetched_at=excluded.fetched_at
        ''', (period_start, today, usd_return, gold_return, btc_usd_return, btc_toman_return,
              starts['USD']['price'], current['USD'], starts['GOLD18']['price'], current['GOLD18'],
              starts['BTCUSD']['price'], current['BTCUSD'], index_return, starts['TEDPIX']['price'], current['TEDPIX'],
              json.dumps(sources, ensure_ascii=False), now.isoformat()))
    print(json.dumps({'periodStart': period_start, 'periodEnd': today, 'usdReturnPct': usd_return,
                      'goldReturnPct': gold_return, 'bitcoinUsdReturnPct': btc_usd_return,
                      'bitcoinTomanReturnPct': btc_toman_return, 'stockIndexReturnPct': index_return}, ensure_ascii=False))


if __name__ == '__main__':
    main()
