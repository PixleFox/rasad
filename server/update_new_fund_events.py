#!/usr/bin/env python3
import json

from fipiran_store import connect
from new_fund_events import sync_new_fund_events


if __name__ == '__main__':
    with connect() as db:
        result = sync_new_fund_events(db)
    print(json.dumps(result, ensure_ascii=False))
