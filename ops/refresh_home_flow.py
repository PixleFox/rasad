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
def flow(record):
    c=record.get('clientType') or {}
    p=record.get('closingPriceInfo') or {}
    buy,sell=map(number,(c.get('buy_I_Volume'),c.get('sell_I_Volume')))
    close,volume,turnover=map(number,(p.get('pClosing'),p.get('qTotTran5J'),p.get('qTotCap')))
    if None in (buy,sell,close,turnover) or close<=0: return None
    estimate=(buy-sell)*close
    if abs(estimate)>turnover or (volume is not None and max(buy,sell)>volume) or (turnover==0 and max(buy,sell)>0):
        return None
    cd,pd=c.get('dEven'),p.get('dEven')
    if cd and pd and str(cd)!=str(pd): return None
    return estimate/1e10,str(pd) if re.fullmatch(r'\d{8}',str(pd)) else None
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
    g=universe(items)
    codes=set().union(*g.values()) if g else set()
    bycode={code:value for code in codes if (value:=flow(batch.get(code) or {})) is not None}
    if len(codes)<200 or len(bycode)<len(codes)*.75: raise ValueError(f'insufficient market coverage {len(bycode)}/{len(codes)}')
    cats={}
    for (typ,sym),boards in g.items():
        x=[bycode[c][0] for c in sorted(boards) if c in bycode]
        if not x: continue
        net=sum(x)
        target=cats.setdefault(typ,{'type':typ,'label':LABELS.get(typ,'سایر'),'inflow':0,'outflow':0,'net':0})
        target['inflow']+=max(0,net);target['outflow']+=max(0,-net);target['net']+=net
    result={'version':1,'receivedAt':now.isoformat(),'requested':len(codes),'available':len(bycode),'sessions':sorted({date for _,date in bycode.values() if date}),'undated':sum(d is None for _,d in bycode.values()),'categories':sorted(cats.values(),key=lambda r:-(r['inflow']+r['outflow']))}
    result['summary']={k:sum(c[k] for c in result['categories']) for k in ('net','inflow','outflow')}
    return result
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
        if max(result['sessions'],default='') < max(last.get('sessions') or [],default=''): raise ValueError('older market session; keeping previous snapshot')
    fd,name=tempfile.mkstemp(prefix='.rasad-flow-',dir=out.parent)
    try:
        with os.fdopen(fd,'w') as f:json.dump(result,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
        os.chmod(name,0o644);os.replace(name,out)
    finally:
        if os.path.exists(name):os.unlink(name)
    print(f"snapshot: {result['available']}/{result['requested']}, sessions={result['sessions']}")
if __name__=='__main__':main(sys.argv[1], '--force' in sys.argv[2:])
