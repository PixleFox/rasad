#!/usr/bin/env python3
"""Bounded read-only official TSETMC historical sample worker. Separate observations, no DB writes.
Never replaces the source_http_cache. Run off-market; publishes only verified, source-dated observations.
"""
import argparse,datetime as dt,fcntl,importlib.util,json,math,os,re,time,urllib.request,urllib.error,sys
from pathlib import Path

def load_module(path):
 s=importlib.util.spec_from_file_location('d06_cache',path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
M=None
BASE='https://cdn.tsetmc.com/api/ClientType/GetClientTypeHistory/'
HEADERS={'User-Agent':'Rasad/1.0 (+https://ra100.ir)','Accept':'application/json'}
def fetch(code,today):
 with urllib.request.urlopen(urllib.request.Request(BASE+code,headers=HEADERS),timeout=10) as r:
  raw=r.read(8*1024*1024+1)
 if len(raw)>8*1024*1024:raise ValueError('oversized history')
 x=json.loads(raw);rows=x.get('clientType')
 if not isinstance(rows,list):raise ValueError('invalid history schema')
 now=dt.datetime.now(dt.timezone.utc).isoformat();first=today-dt.timedelta(days=14);obs={};conflicts=set()
 for r in rows:
  if not isinstance(r,dict) or str(r.get('insCode'))!=code:continue
  day=M.raw_date(r.get('recDate'));buy=M.num(r.get('buy_I_Value'));sell=M.num(r.get('sell_I_Value'))
  if day is None or day<first or day>today or buy is None or sell is None:continue
  date=day.strftime('%Y%m%d');pair=(buy,sell)
  if date in obs and (obs[date]['buy'],obs[date]['sell'])!=pair:conflicts.add(date)
  else:obs[date]={'code':code,'row_code':code,'date':date,'buy':buy,'sell':sell,'fetchedAt':now}
 for date in conflicts:obs.pop(date,None)
 return list(obs.values())
def choose(groups,rows,attempts,day,now,limit):
 # Use same validation and duplicate policy as public collector; order unresolved boards deterministically.
 owners={};verified=set();pairs={};conflicts=set()
 for boards in groups.values():
  for code in boards:owners[code]=owners.get(code,0)+1
 for r in rows:
  code=str(r.get('code'));key=(code,str(r.get('date')));b=M.num(r.get('buy'));s=M.num(r.get('sell'))
  if key[1]!=day or str(r.get('row_code'))!=code or owners.get(code)!=1 or b is None or s is None:continue
  if code in pairs and pairs[code]!=(b,s):conflicts.add(code)
  pairs[code]=(b,s)
 verified=set(pairs)-conflicts
 return sorted(c for c,n in owners.items() if n==1 and c not in verified and float(attempts.get(day+':'+c,0))<=now-6*3600)[:limit]
def selftest():
 groups={(4,'1'):{'10001','10003'},(4,'2'):{'10002','10003'},(4,'3'):{'10004','10005'}}
 row=lambda code,date,buy,sell:{'code':code,'row_code':code,'date':date,'buy':buy,'sell':sell}
 rows=[row('10001','20261221',0,0),row('10002','20261220',20,1),row('10004','20261221',None,4)]
 assert choose(groups,rows,{'20261221:10004':99990},'20261221',100000,25)==['10002','10005']
 assert choose(groups,rows+[row('10001','20261221',1,0)],{},'20261221',100000,25)==['10001','10002','10004','10005']
 print('worker selection tests passed')
def main():
 global M
 ap=argparse.ArgumentParser();ap.add_argument('--module',default='/opt/rasad/collect-client-history-cache.py');ap.add_argument('--state',default='/var/lib/rasad-client-history/state.json');ap.add_argument('--limit',type=int,default=25);ap.add_argument('--self-test',action='store_true');ap.add_argument('--apply',action='store_true');ap.add_argument('--history-out',default='/var/www/html/data/live-flow/client-history-latest.json');ap.add_argument('--home-out',default='/var/www/html/data/home-flow/latest.json');a=ap.parse_args();M=load_module(a.module)
 if a.self_test:selftest();return
 if not 1<=a.limit<=25:ap.error('limit must be 1..25')
 now=dt.datetime.now(dt.timezone.utc);local=now.astimezone(M.TEHRAN);today=local.date();epoch=time.time()
 if a.apply and not (local.hour>=18 or local.hour<2):print('outside worker window, skip');return
 state=Path(a.state);x=json.loads(state.read_text()) if state.exists() else {'observations':[],'attempts':{},'blockedUntil':0}
 if epoch<float(x.get('blockedUntil',0)):print('backoff active');return
 public=json.loads(Path(a.history_out).read_text());day=public['sessionDate'];universe_day=public['universeDate'];assert M.raw_date(day) and dt.date.fromisoformat(universe_day)
 # Read DB first. Sidecar retains accepted recent original rows; never rewrites source cache.
 saved=x.get('universe') or {}
 if saved.get('date')==universe_day and isinstance(saved.get('groups'),list):
  groups={(g[0],g[1]):set(g[2]) for g in saved['groups']}
 else:groups=M.stored_universe(universe_day)
 db=M.cache_rows(today);first=(today-dt.timedelta(days=14)).strftime('%Y%m%d');old=[r for r in x.get('observations',[]) if str(r.get('date',''))>=first];attempts={k:v for k,v in x.get('attempts',{}).items() if k[:8]>=first};selected=choose(groups,db+old,attempts,day,epoch,a.limit)
 if not a.apply:print(json.dumps({'mode':'dry-run','session':day,'selectedCount':len(selected),'existingSidecarRows':len(old)}));return
 state.parent.mkdir(parents=True,exist_ok=True)
 failures=0;success=0;added=0;blocked=0;attempted=0
 # Sequential one process; no retries inside a run. At least 3s delay between requests.
 for code in selected:
  attempted+=1;attempts[day+':'+code]=time.time()
  try:
   rows=fetch(code,today);old.extend(rows);added+=len(rows);success+=1;failures=0
  except urllib.error.HTTPError as e:
   failures+=1
   if e.code in (403,429,503) or failures>=2:blocked=time.time()+2*3600;break
  except Exception:
   failures+=1
   if failures>=2:blocked=time.time()+2*3600;break
  time.sleep(3)
 # Bounded by ~392 boards × 15 days; dedup exact records, preserve disagreements for conflict detection.
 dedup={ (r['code'],r['date'],r['buy'],r['sell']):r for r in old};old=list(dedup.values())
 if len(old)>24000:raise ValueError('sidecar unexpectedly large')
 # State file private, atomic write; avoid public directory and logging values.
 tmp=state.with_suffix('.tmp');tmp.write_text(json.dumps({'observations':old,'attempts':attempts,'blockedUntil':blocked,'universe':{'date':universe_day,'groups':[[k[0],k[1],sorted(v)] for k,v in groups.items()]}},ensure_ascii=False,separators=(',',':'),allow_nan=False));os.chmod(tmp,0o600);os.replace(tmp,state)
 # Shared lock only around atomic publication, not upstream requests. Existing producer remains available.
 # DB read before taking the publication lock keeps existing producer's lock hold brief.
 db=M.cache_rows(today)
 with open('/var/www/html/data/home-flow/.snapshot.lock','a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX)
  # Re-read DB and live metadata so a concurrent newer result cannot be downgraded.
  current=json.loads(Path(a.history_out).read_text());latest_day=current.get('universeDate',universe_day)
  if latest_day!=universe_day:print('universe advanced concurrently; deferred publication');return
  bundle=M.build(groups,db+old,dt.datetime.now(dt.timezone.utc),latest_day)
  for path,data in ((a.history_out,bundle['history']),(a.home_out,bundle['home'])):
   if M.preserve(path,data):M.atomic(path,data)
 print(json.dumps({'attempted':attempted,'planned':len(selected),'succeeded':success,'acceptedRows':added,'backoff':bool(blocked),'publishedDate':bundle['meta']['sessionDate'],'coverage':bundle['meta']['available'],'universe':bundle['meta']['requested']},ensure_ascii=False))
if __name__=='__main__':main()
