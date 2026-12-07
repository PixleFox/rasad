#!/usr/bin/env python3
"""Refresh fund instruments and repair the permanent fund identity catalog."""

import json

from fipiran_store import connect
from fund_master_store import bootstrap
from tsetmc_fund_discovery import (
    discover_market_funds,
    fetch_market_watch_text,
    parse_market_funds,
)


def main():
    records = parse_market_funds(fetch_market_watch_text())
    with connect() as db:
        bootstrap(db)
        discovery = discover_market_funds(db, records)
        db.execute('DELETE FROM fipiran_compare_cache')
        db.commit()
        stats = {
            'active': db.execute(
                "SELECT COUNT(*) FROM fund_master WHERE status='active'"
            ).fetchone()[0],
            'instruments': db.execute(
                'SELECT COUNT(*) FROM fund_market_instrument'
            ).fetchone()[0],
            'multiSymbolFunds': db.execute('''
              SELECT COUNT(*) FROM (
                SELECT fund_id FROM fund_market_instrument
                GROUP BY fund_id HAVING COUNT(DISTINCT symbol) > 1
              )
            ''').fetchone()[0],
            'badAliases': db.execute('''
              SELECT COUNT(*) FROM fund_master
              WHERE fund_id IN ('reg:12570','reg:12571') AND status='active'
            ''').fetchone()[0],
        }
    if stats['instruments'] < 300 or stats['badAliases']:
        raise RuntimeError(f'identity repair validation failed: {stats}')
    print(json.dumps({'ok': True, 'discovery': discovery, 'stats': stats}, ensure_ascii=False))


if __name__ == '__main__':
    main()
