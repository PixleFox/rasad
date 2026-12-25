import email.utils
import json
import math
import os
import re
import sys
import tempfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT='http://127.0.0.1:8787'
LABELS={4:'درآمد ثابت',5:'کالایی',6:'سهامی',7:'مختلط',11:'بازارگردانی',12:'جسورانه',13:'پروژه',16:'خصوصی',17:'نیکوکاری',18:'املاک و مستغلات',21:'بخشی',22:'اهرمی',23:'شاخصی',24:'تضمین اصل سرمایه',25:'بازنشستگی'}
TEHRAN=ZoneInfo('Asia/Tehran')
def public_now():
    req=urllib.request.Request('https://ra100.ir/',method='HEAD')
    with urllib.request.urlopen(req,timeout=5) as r:
        return email.utils.parsedate_to_datetime(r.headers['Date']).astimezone(timezone.utc)
def get(path, payload=None, timeout=22):
    req=urllib.request.Request(ROOT+path,data=json.dumps(payload).encode() if payload else None,headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=timeout) as r:
        return json.load(r)
def number(x):
    if x is None or x is False or (isinstance(x,str) and not x.strip()): return None
    try:
        y=float(x)
        return y if math.isfinite(y) and y>=0 else None
    except (TypeError,ValueError): return None
def session_date(x):
    text=str(x or "")
    if not re.fullmatch(r"\d{8}",text): return None
    try: return datetime.strptime(text,"%Y%m%d").strftime("%Y%m%d")
    except ValueError: return None
def flow(record):
    c=record.get('clientType') or {}; p=record.get('closingPriceInfo') or {}
    cd,pd=session_date(c.get('dEven') or c.get('recDate')),session_date(p.get('dEven'))
    if cd is None or pd is None or cd!=pd: return None
    buy,sell=map(number,(c.get('buy_I_Value'),c.get('sell_I_Value')))
    turnover=number(p.get('qTotCap'))
    if turnover is None:return None
    if buy is not None and sell is not None:
        value=buy-sell
        if max(buy,sell)>turnover:return None
        return value/1e10,pd,'tsetmc-client-dated-values'
    bv,sv,close,volume=map(number,(c.get('buy_I_Volume'),c.get('sell_I_Volume'),p.get('pClosing'),p.get('qTotTran5J')))
    if None in (bv,sv,close) or close<=0:return None
    value=(bv-sv)*close
    if abs(value)>turnover or (volume is not None and max(bv,sv)>volume) or (turnover==0 and max(bv,sv)>0):return None
    return value/1e10,pd,'tsetmc-client-dated-estimate'
def universe(items):
    groups={}
    for r in items:
        name=r.get('name') or ''
        typ=r.get('fundType')
        if typ==17 or 'نیکوکاری' in name: continue
        if 'ضمان' in name or 'گارانتی' in name: typ=7
        ins=str(r.get('insCode') or '').strip()
        sym=str(r.get('smallSymbolName') or '').strip()
        etf=bool(ins and sym) or r.get('typeOfInvest')=='Negotiable'
        if str(r.get('regNo') or '').strip()=='11316': ins,sym='60410592153141114','دلتا'
        if not (etf and re.fullmatch(r'\d{5,32}',ins) and sym): continue
        boards={ins}
        for b in r.get('_rasadMarketInstruments') or []:
            code=str(b.get('insCode') or '').strip()
            if b.get('symbol') and re.fullmatch(r'\d{5,32}',code): boards.add(code)
        key=(typ,re.sub(r'[۲۴24]$','',sym))
        groups.setdefault(key,set()).update(boards)
    return groups
def build(items,batch,now):
    groups=universe(items)
    codes=set().union(*groups.values()) if groups else set()
    observed={code:value for code in codes if (value:=flow(batch.get(code) or {})) is not None}
    day=max((v[1] for v in observed.values()),default=None)
    if day is None or day>now.astimezone(TEHRAN).strftime('%Y%m%d'):
        raise ValueError('no valid dated market session; keeping previous snapshot')
    # Never combine values from multiple dates or count duplicate boards twice.
    owner_count={}
    for group,boards in groups.items():
        for code in boards:owner_count[code]=owner_count.get(code,0)+1
    bycode={code:v for code,v in observed.items() if v[1]==day and owner_count[code]==1}
    if len(codes)<200 or len(bycode)<len(codes)*.75: raise ValueError(f'insufficient same-session coverage {len(bycode)}/{len(codes)}; keeping previous snapshot')
    cats={}
    for (typ,sym),boards in groups.items():
        vals=[bycode[c][0] for c in sorted(boards) if c in bycode]
        if not vals:continue
        net=sum(vals)
        target=cats.setdefault(typ,{'type':typ,'label':LABELS.get(typ,'سایر'),'inflow':0,'outflow':0,'net':0})
        target['inflow']+=max(0,net);target['outflow']+=max(0,-net);target['net']+=net
    source='tsetmc-client-dated-estimate' if any(v[2].endswith('estimate') for v in bycode.values()) else 'tsetmc-client-dated-values'
    result={'version':2,'source':source,'receivedAt':now.isoformat(),'requested':len(codes),'available':len(bycode),'sessionDate':day,'sessions':[day],'undated':0,'partial':len(bycode)<len(codes),'categories':sorted(cats.values(),key=lambda r:-(r['inflow']+r['outflow']))}
    result['summary']={k:sum(c[k] for c in result['categories']) for k in ('net','inflow','outflow')}
    return result
def valid_previous(last):
    return last.get('version')==2 and session_date(last.get('sessionDate')) and last.get('sessions')==[last['sessionDate']] and isinstance(last.get('available'),int) and last['available']>0
def main(path,force=False):
    now=public_now()
    local=now.astimezone(TEHRAN)
    market=local.weekday() in (5,6,0,1,2) and (8*60+30)<=local.hour*60+local.minute<18*60
    out=Path(path)
    if not market and out.exists() and not force: return
    source=get('/api/funds/compare?date='+local.date().isoformat()+'&view=compact',timeout=10)
    items=source.get('items') or source.get('funds') or []
    groups=universe(items)
    codes=sorted(set().union(*groups.values()) if groups else [])
    if not codes: raise ValueError('empty universe; keeping previous snapshot')
    payload=get('/api/tsetmc/batch',{'insCodes':codes,'view':'flow'},timeout=55)
    result=build(items,payload.get('items') or {},public_now())
    if out.exists():
        last=json.loads(out.read_text())
        if valid_previous(last) and (result['sessionDate'] < last['sessionDate'] or (result['sessionDate']==last['sessionDate'] and (result['available']<last['available'] or result['available']/result['requested']<last['available']/max(1,last['requested'])))): raise ValueError('older session or lower same-session coverage; keeping previous snapshot')
    fd,name=tempfile.mkstemp(prefix='.rasad-flow-',dir=out.parent)
    try:
        with os.fdopen(fd,'w') as f:json.dump(result,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        os.chmod(name,0o644);os.replace(name,out)
    finally:
        if os.path.exists(name):os.unlink(name)
    print(f"snapshot: {result['available']}/{result['requested']}, sessions={result['sessions']}")
if __name__=='__main__':
    import fcntl
    with open('/var/www/html/data/home-flow/.snapshot.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        main(sys.argv[1], '--force' in sys.argv[2:])
