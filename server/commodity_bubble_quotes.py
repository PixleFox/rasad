"""Compact, dated TSETMC inputs for gold and silver fund premiums.

Read Rasad's existing upstream response store instead of doing extra market
requests on every page view. Source dates are not cache/insertion dates.
"""
import json
import math
from datetime import date
from zoneinfo import ZoneInfo
from datetime import datetime


def positive(value):
    try:
        number = float(value)
        return number if not isinstance(value, bool) and math.isfinite(number) and number > 0 else None
    except (TypeError, ValueError):
        return None


def market_day(value, today):
    raw = str(value or '')
    if not (len(raw) == 8 and raw.isascii() and raw.isdecimal()):
        return None
    try:
        parsed = date(int(raw[:4]), int(raw[4:6]), int(raw[6:]))
        return parsed.isoformat() if parsed <= today else None
    except ValueError:
        return None


def market_time(value):
    raw = str(value or '')
    if not (raw.isascii() and raw.isdecimal() and len(raw) <= 6):
        return None
    h, m, s = (int(raw.zfill(6)[i:i+2]) for i in (0, 2, 4))
    return f'{h:02d}:{m:02d}:{s:02d}' if 0 <= h < 24 and 0 <= m < 60 and 0 <= s < 60 else None


def observation(price_response, nav_response, today, confirmed_trade_days=()):
    cp = (price_response or {}).get('closingPriceInfo') or {}
    etf = (nav_response or {}).get('etf') or {}
    if not isinstance(cp, dict) or not isinstance(etf, dict):
        return {}
    trade_day = market_day(cp.get('finalLastDate') or cp.get('dEven'), today)
    session_day = market_day(cp.get('dEven'), today)
    # On non-trading days the endpoint reports zero trades for its current
    # session but retains the final last-trade date and price. Require an
    # independently stored traded session for that exact instrument/date.
    retained = bool(trade_day and session_day and trade_day < session_day and
                    trade_day in confirmed_trade_days and not positive(cp.get('zTotTran')))
    trade = positive(cp.get('pDrCotVal')) if trade_day and (positive(cp.get('zTotTran')) or retained) else None
    nav_day = market_day(etf.get('deven') or etf.get('dEven'), today)
    nav = positive(etf.get('pRedTran')) if nav_day else None
    comparable = trade is not None and nav is not None and trade_day == nav_day
    return {
        'marketPrice': trade,
        'marketPriceDate': trade_day if trade else None,
        'marketPriceTime': market_time(cp.get('lastHEven') or cp.get('hEven')) if trade and not retained else None,
        'marketRedemptionNav': nav,
        'marketNavDate': nav_day if nav else None,
        'marketNavTime': market_time(etf.get('hEven')) if nav else None,
        'marketBubble': (trade / nav - 1) * 100 if comparable else None,
        'marketBubbleStatus': ('dated' if comparable else 'different_dates' if trade and nav else 'unavailable'),
    }


def read_observations(db, codes, today=None):
    today = today or datetime.now(ZoneInfo('Asia/Tehran')).date()
    fields = ('ClosingPrice/GetClosingPriceInfo', 'Fund/GetETFByInsCode')
    paths = [f'{key}/{code}' for code in codes for key in fields]
    marks = ','.join('?' for _ in paths)
    entries = db.execute(
        f"SELECT request_path,payload_json,fetched_at FROM source_http_cache "
        f"WHERE source_key='tsetmc' AND request_path IN ({marks})", paths,
    ).fetchall()
    rows = {}
    for entry in entries:
        try:
            payload = json.loads(entry['payload_json'])
        except (TypeError, ValueError):
            continue
        if isinstance(payload, dict):
            rows[entry['request_path']] = payload
    candidates = {}
    for code in codes:
        cp = (rows.get(f'{fields[0]}/{code}') or {}).get('closingPriceInfo') or {}
        if not isinstance(cp, dict):
            continue
        day = market_day(cp.get('finalLastDate'), today)
        session = market_day(cp.get('dEven'), today)
        if day and session and day < session and not positive(cp.get('zTotTran')):
            candidates[code] = day
    confirmed = {}
    if candidates:
        cm = ','.join('?' for _ in candidates)
        days = sorted(set(candidates.values()))
        dm = ','.join('?' for _ in days)
        trades = db.execute(
            f'SELECT f.ins_code,d.observation_date FROM fund_tsetmc_daily d '
            f'JOIN fund_master f ON f.fund_id=d.fund_id '
            f'WHERE f.ins_code IN ({cm}) AND d.observation_date IN ({dm}) '
            f'AND d.market_price>0 AND (d.trade_count>0 OR d.trade_volume>0)',
            [*candidates,*days],
        ).fetchall()
        for item in trades:
            code,day = str(item['ins_code']),str(item['observation_date'])
            if candidates.get(code) == day:
                confirmed.setdefault(code,set()).add(day)
    return {code: observation(rows.get(f'{fields[0]}/{code}'), rows.get(f'{fields[1]}/{code}'), today,
                              confirmed.get(code,())) for code in codes}
