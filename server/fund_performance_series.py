"""Public historical fund comparison from the existing dated source observations."""
from datetime import date,timedelta
from zoneinfo import ZoneInfo
from datetime import datetime
import math
from fund_unit_adjustments import adjustment_factor,suspected_unit_action
from fund_master_store import reconcile_shared_class
from functools import lru_cache

TYPES={4,5,6,7,21,22,23}
def positive(x):
    try:
        n=float(x)
        return n if math.isfinite(n) and n>0 else None
    except (ValueError,TypeError):return None

def build(db,query):
    ids=list(dict.fromkeys(query.get('fund',[])))
    if not 1<=len(ids)<=5 or any(not x or len(x)>180 for x in ids):
        raise ValueError('invalid fund selection')
    today=datetime.now(ZoneInfo('Asia/Tehran')).date()
    try: days=int(query.get('days',['365'])[0])
    except (ValueError,TypeError):raise ValueError('invalid period')
    if days not in (30,90,180,365):raise ValueError('invalid period')
    end=today.isoformat(); start=(today-timedelta(days=days)).isoformat()
    if query.get('start') or query.get('end'):
        try:
            sd=date.fromisoformat(query['start'][0]);ed=date.fromisoformat(query['end'][0])
        except (ValueError,KeyError,IndexError):raise ValueError('invalid range')
        days=(ed-sd).days
        if not 1<=days<=366 or ed>today:raise ValueError('range must be one year or less')
        start=sd.isoformat();end=ed.isoformat()
    marks=','.join('?' for _ in ids)
    catalog={r['fund_id']:dict(r) for r in db.execute(f"""SELECT fund_id,canonical_name,symbol,fund_type,reg_no FROM fund_master
    WHERE fund_id IN ({marks}) AND status='active'""",tuple(ids)).fetchall()}
    funds=[catalog.get(k,{'fund_id':k,'canonical_name':k,'symbol':'','fund_type':None,'reg_no':None}) for k in ids]
    eligible=[r for r in funds if r['fund_type'] is not None]
    result={'requestedStart':start,'requestedEnd':end,'days':days,'source':'nav-first','sourceUrl':'https://www.fipiran.com/','funds':[],'dates':[],'start':None,'end':None}
    raw={x['fund_id']:[] for x in eligible}
    if not eligible:return result
    args=tuple(raw); mq=','.join('?' for _ in args)
    rows=db.execute(f"""SELECT fund_id, observation_date,closing_price,yesterday_price FROM fund_tsetmc_daily
    WHERE fund_id IN ({mq}) AND observation_date BETWEEN ? AND ? ORDER BY fund_id,observation_date""",args+(start,end)).fetchall()
    for r in rows:raw[r['fund_id']].append(dict(r))
    # If some selected funds are non-traded, use a common NAV basis for ALL series.
    # No comparisons of different source definitions; dividend adjustments are not inferred.
    nav=True
    sources={x['fund_id']:'fipiran-redemption-nav' for x in eligible}
    observations={x['fund_id']:{} for x in eligible}
    quality={x['fund_id']:None for x in eligible}
    if nav:
        result.update(source='nav-first',sourceUrl='https://www.fipiran.com/')
        regs=list(dict.fromkeys(str(x['reg_no']) for x in eligible if x['reg_no']))
        if regs:
            rq=','.join('?' for _ in regs)
            # PostgreSQL JSON only; use actual fund observation date, not the snapshot date.
            navrows=db.execute(f"""SELECT snapshot_date,j->>'regNo' AS reg,j->>'smallSymbolName' AS sym,
              j->>'date' AS day,j->>'cancelNav' AS nav,j->>'investedUnits' AS units,j->>'name' AS raw_name
              FROM fipiran_snapshots s CROSS JOIN LATERAL jsonb_array_elements(s.items_json::jsonb) j
              WHERE s.snapshot_date BETWEEN ? AND ? AND j->>'regNo' IN ({rq})
              ORDER BY snapshot_date""",((date.fromisoformat(start)-timedelta(days=14)).isoformat(),end)+tuple(regs)).fetchall()
            byid={str(x['reg_no']):[] for x in eligible if x['reg_no']}
            for r in eligible:
                if r['reg_no']:byid[str(r['reg_no'])].append(r)
            norm=lambda x:str(x or '').replace('ي','ی').replace('ك','ک').replace('\u200c','').replace(' ','')
            for r in navrows:
                day=str(r['day'] or '')[:10]; nv=positive(r['nav'])
                if not nv or not start<=day<=end:continue
                for f in byid.get(r['reg'],[]):
                    corrected=reconcile_shared_class({'regNo':r['reg'],'name':r['raw_name'],'smallSymbolName':r['sym'],'date':r['day'],'cancelNav':nv})
                    if corrected.get('_rasadSourceQuarantine') or norm(f['symbol'])!=norm(corrected.get('smallSymbolName')):continue
                    observations[f['fund_id']][day]=(nv,positive(r['units']))
        for r in db.execute(f"SELECT fund_id,nav_date,redemption_nav,issued_units FROM fund_tsetmc_latest WHERE fund_id IN ({mq}) AND nav_date BETWEEN ? AND ?",args+(start,end)).fetchall():
            nv=positive(r['redemption_nav'])
            if nv:observations[r['fund_id']][r['nav_date']]=(nv,positive(r['issued_units']))
        for f in eligible:
            ob=observations[f['fund_id']]
            vals={}; prev=None
            for day,(nv,units) in sorted(ob.items()):
                if prev:
                    pd,pv,pu=prev
                    factor=adjustment_factor(f['fund_id'],pd,day)
                    if factor==1 and suspected_unit_action(pu,units,pv,nv):
                        quality[f['fund_id']]='unverified-unit-action';vals={};break
                else:factor=1
                vals[day]=(vals[prev[0]]*nv*factor/prev[1]) if prev else 1.0
                prev=(day,nv,units)
            observations[f['fund_id']]=vals
    for f in eligible:
        # Whole period uses one source; no mid-series stitching.
        k=f['fund_id']; obs=observations[k]; market_days=[x['observation_date'] for x in raw[k]]
        affected=(str(f.get('reg_no'))=='12093' and start <= '2026-12-20' and end >= '2026-11-15')
        lacks_boundary=bool(affected and obs and market_days and (min(obs)>min(market_days) or max(obs)<max(market_days)))
        if len(obs)<2 or lacks_boundary:
            sources[k]='tsetmc-adjusted-closing'
            vals={}; factor=1.0
            for r in raw[f['fund_id']]:
                c,y=positive(r['closing_price']),positive(r['yesterday_price'])
                if not c or not y or not .5<=c/y<=1.5:
                    quality[f['fund_id']]='invalid-daily-factor';vals={};break
                factor*=c/y
                vals[r['observation_date']]=factor
            observations[f['fund_id']]=vals
    available=[k for k,v in observations.items() if len(v)>=2]
    result['source']='fipiran-redemption-nav' if available and all(sources[k]=='fipiran-redemption-nav' for k in available) else 'tsetmc-adjusted-closing' if available and all(sources[k]=='tsetmc-adjusted-closing' for k in available) else 'nav-first'
    if result['source']=='tsetmc-adjusted-closing':result['sourceUrl']='https://www.tsetmc.com/'
    common=sorted(set.intersection(*(set(observations[k]) for k in available))) if available else []
    if len(common)>=2:result.update(dates=common,start=common[0],end=common[-1])
    else:common=[]
    for f in funds:
        k=f['fund_id']; v=observations.get(k,{})
        values=[round((v[d]/v[common[0]]-1)*100,6) for d in common] if k in available and common else []
        reason=None if values else quality.get(k) or ('unsupported-category' if k not in observations else 'insufficient-observations')
        result['funds'].append({'id':k,'name':f['canonical_name'],'symbol':f['symbol'],'type':f['fund_type'],'observations':len(v),'first':min(v) if v else None,'last':max(v) if v else None,'values':values,'reason':reason,'source':sources.get(k)})
    return result

import threading
CACHE={}
CACHE_LOCK=threading.Lock()
QUERY_LOCK=threading.BoundedSemaphore(2)
