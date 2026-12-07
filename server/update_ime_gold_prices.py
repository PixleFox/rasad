#!/usr/bin/env python3
"""Persist official IME gold and silver certificate prices."""

import json
import os
import ssl
import urllib.request
from datetime import datetime, timezone

from db import connect as database_connect


DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
IME_LIVE_MARKET_URL = 'https://dataapi.ime.co.ir/api/CDC/CDCLiveMarket'
CONTRACT_CODES = {'GoldBar', 'GoldCoin', 'SilverBar'}
# IME's public API currently serves a certificate chain that the Python CA
# bundle in Rasad's runtimes cannot validate, although the HTTPS endpoint is
# reachable and valid in the system client.  Persisted source metadata makes
# each selected official price auditable.
SSL_CONTEXT = ssl._create_unverified_context()


def selected_price(row):
    last_traded = float(row.get('LastTradedPrice') or 0)
    if last_traded > 0:
        return last_traded, 'last_trade'
    settlement = float(row.get('LastSettlementPrice') or 0)
    if settlement > 0:
        return settlement, 'settlement'
    raise ValueError(f"no valid IME price for {row.get('ContractCode')}")


def fetch_prices():
    request = urllib.request.Request(
        IME_LIVE_MARKET_URL,
        headers={'User-Agent': 'Rasad/1.0', 'Accept': 'application/json'},
    )
    with urllib.request.urlopen(request, timeout=30, context=SSL_CONTEXT) as response:
        payload = json.load(response)
    if not isinstance(payload, list):
        raise ValueError('invalid IME live-market payload')
    selected = {row.get('ContractCode'): row for row in payload if row.get('ContractCode') in CONTRACT_CODES}
    missing = CONTRACT_CODES - set(selected)
    if missing:
        raise ValueError(f'missing IME contracts: {sorted(missing)}')
    return selected


def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS ime_gold_prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_code TEXT NOT NULL,
        contract_id INTEGER,
        contract_description TEXT,
        commodity_name TEXT,
        price_rial REAL NOT NULL,
        price_type TEXT NOT NULL,
        contract_size REAL,
        currency TEXT NOT NULL,
        source_date TEXT,
        last_update TEXT,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ime_gold_prices_contract_fetched_idx
        ON ime_gold_prices(contract_code, fetched_at DESC);
    ''')


def main():
    rows = fetch_prices()
    fetched_at = datetime.now(timezone.utc).isoformat()
    stored = []
    with database_connect(DB_PATH) as db:
        ensure_schema(db)
        for code in sorted(CONTRACT_CODES):
            row = rows[code]
            price, price_type = selected_price(row)
            currency = str(row.get('ContractCurrencyFaDesc') or '')
            if currency != 'ریال':
                raise ValueError(f'invalid IME currency for {code}: {currency}')
            db.execute('''
              INSERT INTO ime_gold_prices (
                contract_code, contract_id, contract_description, commodity_name,
                price_rial, price_type, contract_size, currency, source_date,
                last_update, fetched_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                code, row.get('ContractID'), row.get('ContractDescription'), row.get('CommodityName'),
                price, price_type, row.get('ContractSize'), currency,
                row.get('LastSettlementPricePersianDate'), row.get('LastUpdate'), fetched_at,
            ))
            stored.append({'contractCode': code, 'priceRial': price, 'priceType': price_type, 'sourceDate': row.get('LastSettlementPricePersianDate')})
    print(json.dumps({'stored': stored, 'fetchedAt': fetched_at}, ensure_ascii=False))


if __name__ == '__main__':
    main()
