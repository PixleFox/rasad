"""Dated NAV-first rolling return fields. Preserve raw ingest; cache historical baselines."""
import calendar, json, math, time, threading
from collections import defaultdict
from datetime import date,timedelta
from functools import lru_cache
from db import connect
from fund_master_store import resolve_from_map
from fund_return_policy import pair,positive,observed
FIELDS=(('dailyEfficiency',0),('weeklyEfficiency',0),('monthlyEfficiency',1),('quarterlyEfficiency',3),('sixMonthEfficiency',6),('annualEfficiency',12))
LOCK=threading.RLock()
def anchor(day,field,months):
    if not months:return day-timedelta(days=1 if field=='dailyEfficiency' else 7)
    index=day.year*12+day.month-1-months
    y,m=divmod(index,12);m+=1
    return day.replace(year=y,month=m,day=min(day.day,calendar.monthrange(y,m)[1]))
@lru_cache(maxsize=32)
def baseline(day,bucket):
    # Only actual dates at or before the requested boundary are eligible.
    cutoff=(date.fromisoformat(day)-timedelta(days=14)).isoformat()
    results={}
    with connect() as db:
        mapping={(r['source'],r['source_key']):r['fund_id'] for r in db.execute("SELECT source,source_key,fund_id FROM fund_source_identity").fetchall()}
        for snap in db.execute("SELECT snapshot_date,items_json FROM fipiran_snapshots WHERE snapshot_date BETWEEN ? AND ? ORDER BY snapshot_date DESC",(cutoff,day)).fetchall():
            for item in json.loads(snap['items_json']):
                d=observed(item.get('date') or snap['snapshot_date'],day)
                if not d or not any(positive(item.get(k)) for k in ('cancelNav','statisticalNav','issueNav')):continue
                k=resolve_from_map(item,mapping)
                if not k:continue
                old=results.get(k)
                if old and old['_rasadNavDate']>=d:continue
                results[k]={'_rasadIdentityKey':k,'regNo':item.get('regNo'),'_rasadNavDate':d,'_rasadNavSource':'fipiran',
                    **{k:item.get(k) for k in ('cancelNav','statisticalNav','issueNav','investedUnits')}}
    return results
@lru_cache(maxsize=4)
def market_series(day,bucket):
    begin=(date.fromisoformat(day)-timedelta(days=385)).isoformat()
    out=defaultdict(list)
    with connect() as db:
        for r in db.execute("SELECT fund_id,observation_date,closing_price,yesterday_price FROM fund_tsetmc_daily WHERE observation_date BETWEEN ? AND ? AND closing_price>0 AND yesterday_price>0 ORDER BY fund_id,observation_date",(begin,day)).fetchall():
            c,y=positive(r['closing_price']),positive(r['yesterday_price'])
            if c and y:out[r['fund_id']].append((r['observation_date'],c/y))
    return out
def market_return(points,begin,end,field):
    rows=[(d,r) for d,r in points if d<=end]
    if not rows:return None
    ed=rows[-1][0]
    if not observed(ed,end,7):return None
    if field=='dailyEfficiency':
        r=rows[-1][1]
        return ((r-1)*100,rows[-2][0] if len(rows)>1 else None,ed) if .5<=r<=1.5 else None
    start=next((i for i in range(len(rows)-1,-1,-1) if rows[i][0]<=begin),None)
    if start is None or not observed(rows[start][0],begin,7) or start==len(rows)-1:return None
    win=rows[start:]
    if any(not .5<=r<=1.5 for _,r in win[1:]) or any((date.fromisoformat(b[0])-date.fromisoformat(a[0])).days>7 for a,b in zip(win,win[1:])):return None
    return ((math.prod(r for _,r in win[1:])-1)*100,win[0][0],ed)
def enrich(payload):
    requested=payload.get('requestedDate') or payload.get('date')
    if not requested:return payload
    day=date.fromisoformat(requested)
    # Cache only dated historical baselines and closing history; never freeze latest NAV.
    with LOCK:
        bucket=int(time.monotonic()//900)
        bases={field:(anchor(day,field,m).isoformat()) for field,m in FIELDS}
        archives={field:baseline(d,bucket) for field,d in bases.items()}
        market=market_series(requested,int(time.monotonic()//300))
    out=[]
    for orig in payload.get('items') or []:
        item=dict(orig); fid=item.get('_rasadIdentityKey') or ''
        # Fipiran's published NAV-based efficiencies capture cash-distribution returns.
        # For payout funds, use that reported series only when the dated NAV observation exists.
        payout=bool(positive(item.get('dividendIntervalPeriod')))
        actual=observed(item.get('date'),requested,7)
        meta={}
        for field,_ in FIELDS:
            prev=archives[field].get(fid,{})
            end=item
            result=pair(prev,end,bases[field],requested)
            if (payout or not result or result['basis']!='raw-nav') and actual and any(positive(item.get(k)) for k in ('cancelNav','statisticalNav','issueNav')):
                try:
                    v=float(orig.get(field))
                    if math.isfinite(v) and v>-100:
                        item[field]=v;meta[field]={'source':'fipiran-nav-reported','end':actual};continue
                except (TypeError,ValueError):pass
            if result and result['basis']=='raw-nav':
                item[field]=round(result['value'],6);meta[field]={'source':'nav','start':result['start'],'end':result['end']}
            else:
                r=market_return(market.get(fid,[]),bases[field],requested,field)
                item[field]=round(r[0],6) if r else None
                if r:meta[field]={'source':'tsetmc-adjusted-closing','start':r[1],'end':r[2]}
        item['_rasadPeriodReturnBasis']=meta
        out.append(item)
    return dict(payload,items=out)
