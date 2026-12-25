#!/usr/bin/env python3
"""Read existing public TSETMC ClientType history cache; no network to TSETMC, no DB writes."""
import argparse,datetime as dt,json,math,os,re,subprocess,tempfile,urllib.parse,urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo
TEHRAN=ZoneInfo("Asia/Tehran")
LABELS={4:'درآمد ثابت',5:'کالایی',6:'سهامی',7:'مختلط',11:'بازارگردانی',12:'جسورانه',13:'پروژه',16:'خصوصی',17:'نیکوکاری',18:'املاک و مستغلات',21:'بخشی',22:'اهرمی',23:'شاخصی',24:'تضمین اصل سرمایه',25:'بازنشستگی'}
def raw_date(x):
 s=str(x or "")
 if not re.fullmatch(r"\d{8}",s):return None
 try:return dt.datetime.strptime(s,"%Y%m%d").date()
 except ValueError:return None
def num(x):
 if x is None or isinstance(x,bool) or str(x).strip()=="":return None
 try:
  y=float(x);return y if math.isfinite(y) and y>=0 else None
 except (ValueError,TypeError):return None
def universe(items):
 groups={}
 for r in items:
  name=r.get("name") or "";typ=r.get("fundType")
  if typ==17 or "نیکوکاری" in name:continue
  if "ضمان" in name or "گارانتی" in name:typ=7
  ins=str(r.get("insCode") or "").strip();sym=str(r.get("smallSymbolName") or "").strip()
  etf=bool(ins and sym) or r.get("typeOfInvest")=="Negotiable"
  if str(r.get("regNo") or "").strip()=="11316":ins,sym="60410592153141114","دلتا"
  if not (etf and re.fullmatch(r"\d{5,32}",ins) and sym):continue
  boards={ins}
  for b in r.get("_rasadMarketInstruments") or []:
   code=str(b.get("insCode") or "").strip()
   if b.get("symbol") and re.fullmatch(r"\d{5,32}",code):boards.add(code)
  groups.setdefault((typ,re.sub(r"[۲۴24]$","",sym)),set()).update(boards)
 return groups
def stored_universe(day):
 u="https://ra100.ir/api/funds/compare?"+urllib.parse.urlencode({"date":day,"view":"compact","source":"stored"})
 with urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"RasadHistoryCacheCollector/1.0"}),timeout=12) as r:
  data=r.read(8*1024*1024+1)
 if len(data)>8*1024*1024:raise ValueError("universe response too large")
 x=json.loads(data)
 if x.get("date")!=day or x.get("requestedDate")!=day:raise ValueError("stored universe date mismatch")
 items=x.get("items")
 if not isinstance(items,list) or len(items)<200:raise ValueError("stored universe invalid")
 return universe(items)
def cache_rows(today):
 first=(today-dt.timedelta(days=14)).strftime("%Y%m%d");last=today.strftime("%Y%m%d")
 sql="""BEGIN READ ONLY; SET LOCAL statement_timeout='8000ms';
 SELECT json_build_object('code',substring(c.request_path from '/([0-9]+)$'),'row_code',j->>'insCode','date',j->>'recDate','buy',j->>'buy_I_Value','sell',j->>'sell_I_Value','fetchedAt',c.fetched_at)
 FROM source_http_cache c
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.payload_json::jsonb->'clientType')='array' THEN c.payload_json::jsonb->'clientType' ELSE '[]'::jsonb END) j
 WHERE c.source_key='tsetmc' AND c.request_path ~ '^ClientType/GetClientTypeHistory/[0-9]+$'
 AND j->>'recDate' ~ '^[0-9]{8}$' AND j->>'recDate' BETWEEN '"""+first+"' AND '"+last+"' LIMIT 20000; ROLLBACK;"
 cmd=["runuser","-u","postgres","--","psql","-d","rasad","-qAt","-v","ON_ERROR_STOP=1"]
 p=subprocess.run(cmd,input=sql,text=True,cwd="/tmp",capture_output=True,timeout=12,check=True)
 lines=[json.loads(l) for l in p.stdout.splitlines() if l.startswith("{")]
 if len(lines)>=20000:raise ValueError("cache query cap reached; do not infer coverage")
 return lines
def build(groups,rows,now,universe_date):
 codes=set().union(*groups.values()) if groups else set()
 if len(codes)<200:raise ValueError("stored ETF board universe insufficient")
 owners={}
 for g,boards in groups.items():
  for code in boards:owners[code]=owners.get(code,0)+1
 today=now.astimezone(TEHRAN).date(); obs={};conflicts=set()
 for r in rows:
  code=str(r.get("code") or "");day=raw_date(r.get("date"));buy=num(r.get("buy"));sell=num(r.get("sell"))
  if code not in codes or owners[code]!=1 or str(r.get("row_code") or "")!=code or day is None or day>today or buy is None or sell is None:continue
  key=(code,day.strftime("%Y%m%d"));pair=(buy,sell)
  if key in obs and obs[key][:2]!=pair:conflicts.add(key)
  else:obs[key]=(buy,sell,r.get("fetchedAt"))
 for key in conflicts:obs.pop(key,None)
 bydate={}
 for code,day in obs:bydate[day]=bydate.get(day,0)+1
 if not bydate:raise ValueError("no date-valid public history rows for ETF universe")
 day=max(bydate);selected={code:record for (code,date),record in obs.items() if date==day}
 items={code:{"sessionDate":day,"netFlow":(x[0]-x[1])/1e10} for code,x in selected.items()}
 cats={}
 for (typ,sym),boards in groups.items():
  vals=[items[c]["netFlow"] for c in sorted(boards) if c in items]
  if not vals:continue
  net=sum(vals);target=cats.setdefault(typ,{"type":typ,"label":LABELS.get(typ,"سایر"),"inflow":0,"outflow":0,"net":0})
  target["inflow"]+=max(0,net);target["outflow"]+=max(0,-net);target["net"]+=net
 receivedAt=now.isoformat()
 meta={"source":"tsetmc-client-history-values","receivedAt":receivedAt,"requested":len(codes),"available":len(items),"sessionDate":day,"universeDate":universe_date,"partial":len(items)<len(codes),"ambiguousBoardCount":sum(v>1 for v in owners.values()),"conflictingRows":len(conflicts),"sessionObservedCounts":dict(sorted(bydate.items(),reverse=True))}
 home=dict(meta,version=2,sessions=[day],undated=0,categories=sorted(cats.values(),key=lambda r:-(r["inflow"]+r["outflow"])))
 home["summary"]={k:sum(c[k] for c in home["categories"]) for k in ("net","inflow","outflow")}
 history=dict(meta,version=1,items=items)
 return {"meta":meta,"history":history,"home":home}
def atomic(path,x):
 path=Path(path);fd,name=tempfile.mkstemp(prefix=".rasad-client-history-",dir=path.parent)
 try:
  with os.fdopen(fd,"w") as f:json.dump(x,f,ensure_ascii=False,separators=(",",":"),allow_nan=False);f.flush();os.fsync(f.fileno())
  os.chmod(name,0o644);os.replace(name,path)
 finally:
  if os.path.exists(name):os.unlink(name)
def preserve(path,d):
 p=Path(path)
 if not p.exists():return True
 last=json.loads(p.read_text());old=raw_date(last.get("sessionDate"))
 if old is None or last.get("version")!=d.get("version") or last.get("source") not in {"tsetmc-client-history-values","tsetmc-client-dated-values","tsetmc-client-dated-estimate"}:return True
 # Never displace a newer valid session or a better coverage snapshot for the same date.
 if last["sessionDate"]>d["sessionDate"]:return False
 if last["sessionDate"]==d["sessionDate"] and (last.get("available",0)>d["available"] or last.get("available",0)/max(1,last.get("requested",1))>d["available"]/d["requested"]):return False
 return True
def selftest():
 today=dt.datetime(2026,12,23,tzinfo=dt.timezone.utc)
 groups={(4,"x"+str(i)):{str(i+10000)} for i in range(200)}
 r=[{"code":"10000","row_code":"10000","date":"20261221","buy":"100","sell":"50"},{"code":"10001","row_code":"10001","date":"20261220","buy":"300","sell":"100"},{"code":"10002","row_code":"10002","date":"20261221","buy":"100","sell":"100"},{"code":"10003","row_code":"99999","date":"20261223","buy":"900","sell":"0"}]
 x=build(groups,r,today,"2026-12-21");assert x["meta"]["sessionDate"]=="20261221" and x["meta"]["available"]==2 and x["home"]["summary"]["net"]==50/1e10 and x["history"]["items"]["10002"]["netFlow"]==0 and x["meta"]["partial"]
 print("history cache synthetic test passed")
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument("--universe-date");ap.add_argument("--emit-bundle",action="store_true");ap.add_argument("--self-test",action="store_true")
 ap.add_argument("--apply",action="store_true");ap.add_argument("--history-out");ap.add_argument("--home-out")
 a=ap.parse_args()
 if a.self_test:selftest();return
 if a.apply and not (a.history_out and a.home_out):ap.error("explicit history/home paths required")
 if not a.apply and (a.history_out or a.home_out):ap.error("writing requires --apply")
 day=a.universe_date
 if not day:
  x=json.loads(Path("/var/www/html/home-market-maps/snapshot.json").read_text());day=x.get("date")
 day=dt.date.fromisoformat(day).isoformat();now=dt.datetime.now(dt.timezone.utc)
 bundle=build(stored_universe(day),cache_rows(now.astimezone(TEHRAN).date()),now,day)
 if a.apply:
  for path,data in ((a.history_out,bundle["history"]),(a.home_out,bundle["home"])):
   if preserve(path,data):atomic(path,data)
 if a.emit_bundle:print(json.dumps(bundle,ensure_ascii=False,separators=(",",":"),allow_nan=False))
 else:print(json.dumps(bundle["meta"],ensure_ascii=False,separators=(",",":"),allow_nan=False))
if __name__=="__main__":main()

