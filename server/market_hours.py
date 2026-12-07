#!/usr/bin/env python3
"""Iran fund-market clock shared by ingestion and API cache policy."""

from datetime import datetime, time
from zoneinfo import ZoneInfo


TEHRAN = ZoneInfo('Asia/Tehran')
MARKET_DAYS = {5, 6, 0, 1, 2}  # Saturday through Wednesday
MARKET_OPEN = time(8, 30)
MARKET_CLOSE = time(18, 0)


def market_is_open(now=None):
    now = now or datetime.now(TEHRAN)
    if now.tzinfo is None:
        now = now.replace(tzinfo=TEHRAN)
    else:
        now = now.astimezone(TEHRAN)
    return now.weekday() in MARKET_DAYS and MARKET_OPEN <= now.time() < MARKET_CLOSE
