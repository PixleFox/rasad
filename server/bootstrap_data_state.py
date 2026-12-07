#!/usr/bin/env python3
"""Initialize pipeline state from already persisted production facts."""

import json

from data_pipeline import ensure_schema
from db import connect


SOURCES = {
    'fund_identity': ("SELECT MAX(updated_at) AS success_at, MAX(last_seen) AS effective_date FROM fund_master",),
    'tsetmc_market': ("SELECT MAX(fetched_at) AS success_at, MAX(aum_date) AS effective_date FROM fund_tsetmc_latest",),
    'fipiran_snapshot': ("SELECT MAX(fetched_at) AS success_at, MAX(snapshot_date) AS effective_date FROM fipiran_snapshots",),
    'fund_daily_flows': ("SELECT MAX(calculated_at) AS success_at, MAX(flow_date) AS effective_date FROM fund_daily_flows",),
    'exchange_rates': ("SELECT MAX(fetched_at) AS success_at, MAX(source_date) AS effective_date FROM exchange_rates",),
    'market_benchmarks': ("SELECT MAX(fetched_at) AS success_at, MAX(period_end) AS effective_date FROM market_benchmark_snapshots",),
    'inflation': ("SELECT MAX(fetched_at) AS success_at, MAX(reference_month) AS effective_date FROM inflation_rates",),
    'new_funds': ("SELECT MAX(detected_at) AS success_at, MAX(event_date) AS effective_date FROM new_fund_events",),
    'ime_gold': ("SELECT MAX(fetched_at) AS success_at, MAX(source_date) AS effective_date FROM ime_gold_prices",),
    'gold_portfolios': ("SELECT MAX(stored_at) AS success_at, MAX(report_end_date) AS effective_date FROM gold_portfolio_snapshots",),
    'leveraged_portfolios': ("SELECT MAX(stored_at) AS success_at, MAX(report_end_date) AS effective_date FROM leveraged_portfolio_snapshots",),
}


def main():
    with connect() as db:
        ensure_schema(db)
        for dataset, (query,) in SOURCES.items():
            try:
                row = db.execute(query).fetchone()
            except Exception as exc:
                print(json.dumps({'dataset': dataset, 'status': 'missing', 'error': str(exc)}, ensure_ascii=False))
                continue
            success_at = row['success_at'] if row else None
            if not success_at:
                continue
            run_id = f'bootstrap:{dataset}'
            db.execute('''
              INSERT INTO dataset_state(
                dataset_key,last_attempt_at,last_success_at,effective_date,coverage_pct,status,last_run_id,details_json
              ) VALUES(?,?,?,?,?,?,?,?)
              ON CONFLICT(dataset_key) DO UPDATE SET
                last_attempt_at=excluded.last_attempt_at,last_success_at=excluded.last_success_at,
                effective_date=excluded.effective_date,status=excluded.status,last_run_id=excluded.last_run_id,
                details_json=excluded.details_json
            ''', (
                dataset, success_at, success_at, row['effective_date'], None, 'success', run_id,
                json.dumps({'origin': 'persisted-production-state'}, separators=(',', ':')),
            ))
            print(json.dumps({'dataset': dataset, 'status': 'seeded', 'lastSuccessAt': success_at}, ensure_ascii=False))


if __name__ == '__main__':
    main()
