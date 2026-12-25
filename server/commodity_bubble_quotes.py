"""Compact, dated TSETMC inputs for gold and silver fund premiums.

Read Rasad's existing upstream response store instead of doing extra market
requests on every page view. Source dates are not cache/insertion dates.
"""
import json
import math
from datetime import date, timedelta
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
    current = {code: observation(rows.get(f'{fields[0]}/{code}'), rows.get(f'{fields[1]}/{code}'), today,
                              confirmed.get(code,())) for code in codes}


    # Never substitute today's mismatched NAV for a verified earlier price.
    # A same-day current TSETMC quote outranks historical sources.
    return merge_last_pairs(db, codes, current, today)


def ensure_pair_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS commodity_bubble_verified_pairs (
      ins_code TEXT NOT NULL, session_date TEXT NOT NULL,
      market_price DOUBLE PRECISION NOT NULL, redemption_nav DOUBLE PRECISION NOT NULL,
      market_time TEXT, nav_time TEXT, captured_at TEXT NOT NULL,
      PRIMARY KEY(ins_code,session_date)
    )""")


def archive_verified_pair(db, code, obs, captured_at):
    # Call only from the close capture job, not an anonymous GET.
    if obs.get('marketBubbleStatus') != 'dated':
        return
    dt = obs.get('marketPriceDate')
    trade, nav = positive(obs.get('marketPrice')), positive(obs.get('marketRedemptionNav'))
    if not dt or dt != obs.get('marketNavDate') or not trade or not nav:
        return
    db.execute("""INSERT INTO commodity_bubble_verified_pairs
      (ins_code,session_date,market_price,redemption_nav,market_time,nav_time,captured_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(ins_code,session_date) DO UPDATE SET
      market_price=excluded.market_price,redemption_nav=excluded.redemption_nav,
      market_time=excluded.market_time,nav_time=excluded.nav_time,captured_at=excluded.captured_at
      WHERE excluded.captured_at>=commodity_bubble_verified_pairs.captured_at""",
      (code,dt,trade,nav,obs.get('marketPriceTime'),obs.get('marketNavTime'),captured_at))


def historical_pair(day, trade, nav, source, trade_time=None, nav_time=None):
    trade, nav = positive(trade), positive(nav)
    if not day or trade is None or nav is None:
        return None
    return {'marketPrice':trade,'marketPriceDate':day,'marketPriceTime':trade_time,
            'marketRedemptionNav':nav,'marketNavDate':day,'marketNavTime':nav_time,
            'marketBubble':(trade/nav-1)*100,'marketBubbleStatus':'dated',
            'marketBubbleSource':source}


def history_rows(db, codes, today):
    if not codes:
        return {}
    # Constrain both snapshot scan and observation age to 31 calendar days.
    oldest=(today-timedelta(days=31)).isoformat()
    end=today.isoformat()
    m=','.join('?' for _ in codes)
    pairs={}
    def accept(code, pair):
        if pair and code in codes and (code not in pairs or pair['marketPriceDate'] > pairs[code]['marketPriceDate']):
            pairs[code]=pair
    # Archived TSETMC exact pairs preferred for the same day. No cross-date joins.
    saved=db.execute(f"""SELECT ins_code,session_date,market_price,redemption_nav,market_time,nav_time
      FROM commodity_bubble_verified_pairs WHERE ins_code IN ({m})
      AND session_date BETWEEN ? AND ? ORDER BY session_date DESC""",[*codes,oldest,end]).fetchall()
    for r in saved:
        accept(str(r['ins_code']),historical_pair(str(r['session_date']),r['market_price'],r['redemption_nav'],
            'tsetmc-verified-session',r['market_time'],r['nav_time']))
    # Current source cache is not historical. Recover older NAV observations from
    # official persisted fund snapshots: require explicit cancellation NAV and
    # its actual item date, matching an independently traded TSETMC session exactly.
    daily=db.execute(f"""SELECT f.ins_code,d.observation_date,d.market_price
      FROM fund_tsetmc_daily d JOIN fund_master f ON f.fund_id=d.fund_id
      WHERE f.ins_code IN ({m}) AND d.observation_date BETWEEN ? AND ?
      AND d.market_price>0 AND (d.trade_count>0 OR d.trade_volume>0)""",[*codes,oldest,end]).fetchall()
    prices={(str(r['ins_code']),str(r['observation_date'])):r['market_price'] for r in daily}
    # PostgreSQL JSON extraction limits transport to the requested instruments.
    if getattr(db,'is_postgres',False):
        navs=db.execute(f"""SELECT i->>'insCode' AS code,LEFT(i->>'date',10) AS dt,
          i->>'cancelNav' AS nav FROM fipiran_snapshots s
          CROSS JOIN LATERAL jsonb_array_elements(s.items_json::jsonb) i
          WHERE s.snapshot_date BETWEEN ? AND ? AND i->>'insCode' IN ({m})
          AND i->>'fundType'='5' AND i->>'typeOfInvest'='Negotiable'
          ORDER BY s.snapshot_date DESC""",[oldest,end,*codes]).fetchall()
    else:
        navs=[]
        for r in db.execute("""SELECT items_json FROM fipiran_snapshots
           WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date DESC""",(oldest,end)).fetchall():
            try:
                for i in json.loads(r['items_json']):
                    if str(i.get('fundType'))=='5' and i.get('typeOfInvest')=='Negotiable':
                        navs.append({'code':str(i.get('insCode')),'dt':str(i.get('date',''))[:10],'nav':i.get('cancelNav')})
            except (TypeError,ValueError):
                continue
    for r in navs:
        code,dt=str(r['code']),str(r['dt'])
        if code in codes and oldest<=dt<=end and (code,dt) in prices:
            accept(code,historical_pair(dt,prices[(code,dt)],r['nav'],'tsetmc-trade+official-fund-nav'))
    return pairs


def merge_last_pairs(db,codes,current,today):
    today_iso=today.isoformat()
    needs=[code for code in codes if current[code].get('marketBubbleStatus')!='dated' or
           current[code].get('marketPriceDate')!=today_iso]
    old=history_rows(db,needs,today) if needs else {}
    for code, obs in current.items():
        obs['marketBubbleSource']='tsetmc-current-cache' if obs.get('marketBubbleStatus')=='dated' else None
        recovered=old.get(code)
        if recovered and (obs.get('marketBubbleStatus')!='dated' or
                          recovered['marketPriceDate']>(obs.get('marketPriceDate') or '')):
            # Prefer more recent retained quote from confirmed same session.
            if (recovered['marketPriceDate']==obs.get('marketPriceDate') and
                positive(obs.get('marketPrice')) and recovered['marketBubbleSource']!='tsetmc-verified-session'):
                recovered=historical_pair(recovered['marketPriceDate'],obs['marketPrice'],
                    recovered['marketRedemptionNav'],'tsetmc-trade+official-fund-nav',
                    obs.get('marketPriceTime'),recovered.get('marketNavTime'))
            current[code]={**recovered,'latestMarketPriceDate':obs.get('marketPriceDate'),
                'latestMarketNavDate':obs.get('marketNavDate')}
    return current
