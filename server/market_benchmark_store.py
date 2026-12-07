import json


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS market_benchmark_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        usd_return_pct REAL NOT NULL,
        gold_return_pct REAL NOT NULL,
        bitcoin_usd_return_pct REAL NOT NULL,
        bitcoin_toman_return_pct REAL NOT NULL,
        usd_start REAL NOT NULL,
        usd_end REAL NOT NULL,
        gold_start REAL NOT NULL,
        gold_end REAL NOT NULL,
        bitcoin_usd_start REAL NOT NULL,
        bitcoin_usd_end REAL NOT NULL,
        sources_json TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        UNIQUE(period_end)
      );
      CREATE INDEX IF NOT EXISTS market_benchmark_latest_idx
        ON market_benchmark_snapshots(fetched_at DESC);
      CREATE TABLE IF NOT EXISTS market_price_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset TEXT NOT NULL,
        price_date TEXT NOT NULL,
        price REAL NOT NULL,
        unit TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_url TEXT NOT NULL,
        stored_at TEXT NOT NULL,
        UNIQUE(asset, price_date, source_name)
      );
      CREATE INDEX IF NOT EXISTS market_price_asset_date_idx
        ON market_price_history(asset, price_date DESC);
    ''')
    snapshot_columns = {row[1] for row in db.execute('PRAGMA table_info(market_benchmark_snapshots)')}
    for name in ('index_return_pct', 'index_start', 'index_end'):
        if name not in snapshot_columns:
            db.execute(f'ALTER TABLE market_benchmark_snapshots ADD COLUMN {name} REAL')


def latest_payload(db):
    ensure_schema(db)
    row = db.execute('''
      SELECT period_start, period_end, usd_return_pct, gold_return_pct,
             bitcoin_usd_return_pct, bitcoin_toman_return_pct,
             usd_start, usd_end, gold_start, gold_end,
             bitcoin_usd_start, bitcoin_usd_end,
             index_return_pct, index_start, index_end, sources_json, fetched_at
      FROM market_benchmark_snapshots ORDER BY fetched_at DESC LIMIT 1
    ''').fetchone()
    if not row:
        return None
    item = dict(row)
    sources = json.loads(item.pop('sources_json'))
    return {
        'periodStart': item.pop('period_start'),
        'periodEnd': item.pop('period_end'),
        'fetchedAt': item.pop('fetched_at'),
        'markets': {
            'usd': {
                'label': 'دلار آزاد',
                'returnPct': item.pop('usd_return_pct'),
                'startValue': item.pop('usd_start'),
                'endValue': item.pop('usd_end'),
                'unit': 'ریال',
                'source': sources['usd'],
            },
            'gold': {
                'label': 'طلای ۱۸ عیار',
                'returnPct': item.pop('gold_return_pct'),
                'startValue': item.pop('gold_start'),
                'endValue': item.pop('gold_end'),
                'unit': 'ریال/گرم',
                'source': sources['gold'],
            },
            'bitcoin': {
                'label': 'بیت‌کوین (تومانی)',
                'returnPct': item.pop('bitcoin_toman_return_pct'),
                'usdReturnPct': item.pop('bitcoin_usd_return_pct'),
                'startValueUsd': item.pop('bitcoin_usd_start'),
                'endValueUsd': item.pop('bitcoin_usd_end'),
                'source': sources['bitcoin'],
                'calculation': 'بازده دلاری بیت‌کوین × تغییر دلار آزاد در همان دوره',
            },
            'stockIndex': {
                'label': 'شاخص کل بورس',
                'returnPct': item.pop('index_return_pct'),
                'startValue': item.pop('index_start'),
                'endValue': item.pop('index_end'),
                'unit': 'واحد',
                'source': sources['stockIndex'],
            },
        },
    }


def range_payload(db, start_date, end_date, asset='TEDPIX'):
    ensure_schema(db)

    def nearest_on_or_before(target_date):
        row = db.execute('''
          SELECT price_date, price, source_name, source_url, stored_at
          FROM market_price_history
          WHERE asset = ? AND price_date <= ?
          ORDER BY price_date DESC LIMIT 1
        ''', (asset, target_date)).fetchone()
        return dict(row) if row else None

    start = nearest_on_or_before(start_date)
    end = nearest_on_or_before(end_date)
    if not start or not end or start['price'] <= 0 or end['price'] <= 0 or start['price_date'] >= end['price_date']:
        return None
    return_pct = (end['price'] / start['price'] - 1) * 100
    return {
        'asset': asset,
        'label': 'شاخص کل بورس',
        'returnPct': return_pct,
        'requestedStartDate': start_date,
        'requestedEndDate': end_date,
        'startDate': start['price_date'],
        'endDate': end['price_date'],
        'startValue': start['price'],
        'endValue': end['price'],
        'source': {'name': start['source_name'], 'url': start['source_url']},
        'fetchedAt': end['stored_at'],
    }
