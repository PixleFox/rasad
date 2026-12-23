import json, math, sys
from datetime import date, datetime, timezone, timedelta
from update_market_benchmarks import DB_PATH, fetch_stock_index_history, store_stock_index_history
from db import connect
from market_benchmark_store import range_payload

def main():
    dry = "--dry" in sys.argv
    now = datetime.now(timezone.utc)
    today = now.date()
    rows = fetch_stock_index_history()
    values = {}
    for row in rows:
        day = date.fromisoformat(row["date"])
        price = float(row["price"])
        if day > today or not math.isfinite(price) or price <= 0:
            raise ValueError("invalid official TEDPIX observation")
        if row["date"] in values and values[row["date"]] != price:
            raise ValueError("conflicting TEDPIX prices at one date")
        values[row["date"]] = price
    if len(values) < 1000 or (today-date.fromisoformat(max(values))).days > 7:
        raise ValueError("official TEDPIX history incomplete or stale")
    with connect(DB_PATH) as db:
        existing = {str(r["price_date"]):float(r["price"]) for r in db.execute("SELECT price_date, price FROM market_price_history WHERE asset = ? AND source_name = ?", ("TEDPIX","TSETMC")).fetchall()}
        if existing and max(values) < max(existing):
            raise ValueError("official history regressed")
        # Fill missing dates, allow corrections only to the latest already stored point
        # and leave validated older history unchanged.
        old_latest = max(existing,default="")
        delta = [{"date":d,"price":p} for d,p in sorted(values.items()) if d not in existing or (d >= old_latest and existing[d] != p)]
        if not dry:
            store_stock_index_history(db,delta,now.isoformat())
        print(json.dumps({"date":max(values),"source":"TSETMC TEDPIX","sourceRows":len(values),"newOrUpdatedDates":len(delta),"previousLatest":old_latest,"dry":dry},ensure_ascii=False))
if __name__ == "__main__":
    main()

