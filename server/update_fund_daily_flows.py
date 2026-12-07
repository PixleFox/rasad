#!/usr/bin/env python3
import argparse
import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fipiran_store import connect, fetch_days, read_snapshot
from fund_daily_flow_store import backfill_daily_flows, ensure_schema, store_snapshot_pair
from fund_flow_history import snapshot_effective_date


TEHRAN = ZoneInfo('Asia/Tehran')


def main():
    parser = argparse.ArgumentParser(description='Persist daily per-fund money flow')
    parser.add_argument('--backfill-days', type=int, default=0)
    parser.add_argument('--no-refresh', action='store_true')
    args = parser.parse_args()
    today = datetime.now(TEHRAN).date()
    if args.backfill_days:
        with connect() as db:
            ensure_schema(db)
            results = backfill_daily_flows(
                db, (today - timedelta(days=max(1, args.backfill_days))).isoformat(), today.isoformat(),
            )
        print(json.dumps({'mode': 'backfill', 'days': len(results)}, ensure_ascii=False))
        return

    day = today.isoformat()
    if not args.no_refresh:
        _, errors = fetch_days([day], refresh=True, workers=1)
        if errors:
            raise RuntimeError(errors[day])
    current = read_snapshot(day)
    if not current:
        raise RuntimeError('current snapshot unavailable')
    effective_day = snapshot_effective_date(current['items'], day)
    with connect() as db:
        ensure_schema(db)
        previous_rows = db.execute('''
          SELECT snapshot_date, items_json FROM fipiran_snapshots
          WHERE snapshot_date < ? ORDER BY snapshot_date DESC LIMIT 30
        ''', (day,)).fetchall()
        previous = None
        previous_effective_day = None
        for candidate in previous_rows:
            candidate_items = json.loads(candidate['items_json'])
            candidate_effective = snapshot_effective_date(candidate_items, candidate['snapshot_date'])
            if candidate_effective < effective_day:
                previous = candidate_items
                previous_effective_day = candidate_effective
                break
        if not previous:
            raise RuntimeError('previous snapshot unavailable')
        result = store_snapshot_pair(
            db, effective_day, current['items'], previous, previous_effective_day,
        )
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
