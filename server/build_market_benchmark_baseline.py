#!/usr/bin/env python3
"""Build the historical seed used when production cannot reach public history APIs."""
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

TGJU_URL = 'https://api.tgju.org/v1/market/indicator/summary-table-data/{slug}?lang=fa&order_dir=desc&start=0&length=430&draw=1'
COINGECKO_URL = 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365&interval=daily'
OUTPUT = Path(__file__).with_name('market_benchmark_baseline.json')


def fetch_json(url):
    result = subprocess.run(
        ['curl', '-L', '--compressed', '-sS', '--fail', '-A', 'Rasad/1.0 (+https://ra100.ir)', url],
        check=True, capture_output=True, text=True,
    )
    return json.loads(result.stdout)


def tgju_series(slug):
    payload = fetch_json(TGJU_URL.format(slug=slug))
    return [
        {'date': row[6].replace('/', '-'), 'price': float(row[3].replace(',', ''))}
        for row in payload.get('data', [])
        if len(row) >= 7 and row[3] not in ('', '-')
    ]


def main():
    bitcoin = fetch_json(COINGECKO_URL)
    payload = {
        'generatedAt': datetime.now(timezone.utc).isoformat(),
        'series': {
            'USD': tgju_series('price_dollar_rl'),
            'GOLD18': tgju_series('geram18'),
            'BTCUSD': [
                {'date': datetime.fromtimestamp(point[0] / 1000, timezone.utc).date().isoformat(), 'price': float(point[1])}
                for point in bitcoin.get('prices', [])
            ],
        },
        'sources': {
            'USD': 'https://www.tgju.org/profile/price_dollar_rl/history',
            'GOLD18': 'https://www.tgju.org/profile/geram18/history',
            'BTCUSD': 'https://www.coingecko.com/en/coins/bitcoin/historical_data',
        },
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(json.dumps({key: len(value) for key, value in payload['series'].items()}))


if __name__ == '__main__':
    main()
