#!/usr/bin/env python3
"""Daily calendar contracts: public read-only, no personal data."""
import datetime as d,json,math,os,pathlib,subprocess,sys
from zoneinfo import ZoneInfo
HOST="https://ra100.ir"
BASE=pathlib.Path("/var/lib/rasad-synthetic-health/calendar")
UTC=d.timezone.utc
def get(path):
 p=subprocess.run(["curl","-sS","--fail","--compressed","--connect-timeout","4","--max-time","15","--max-filesize","2097152",HOST+path],capture_output=True,timeout=18)
 if p.returncode:raise RuntimeError("HTTP/transport failure "+str(p.returncode))
 return json.loads(p.stdout)
def date(s):
 if not s:return None
 return d.date.fromisoformat(s[:10])
def inspect(day,j):
 assert j.get("requestedDate")==day and j.get("date")==day,"request date mismatch"
 a=j.get("items");assert isinstance(a,list) and a,"missing rows"
 keys=[x.get("_rasadIdentityKey") for x in a];assert all(keys) and len(keys)==len(set(keys)),"identity missing or duplicated"
 target=date(day)
 for x in a:
  for k in ("_rasadDataDate","_rasadNavDate","_rasadAumDate","_rasadReturnDate","initiationDate"):
   xday=date(x.get(k))
   assert xday is None or xday<=target,"future dated field "+k
  # Missing observations are permitted. They must not be interpreted as effective today.
  for k in ("cancelNav","netAsset"):
   y=x.get(k)
   if y is not None:assert isinstance(y,(int,float)) and math.isfinite(y) and y>=0,"invalid numeric "+k
 c=j.get("coverage");assert isinstance(c,dict) and c.get("requestedDate")==day and c.get("dataDate")==day,"coverage date mismatch"
 assert c["current"]+c["fallback"]+c["undated"]==c["total"],"denominator mismatch"
 return {"rows":len(a),"unique":len(keys),"nav_date_present":sum(bool(x.get("_rasadNavDate")) for x in a),"nav_numeric":sum(isinstance(x.get("cancelNav"),(int,float)) and x["cancelNav"]>0 for x in a),"coverage":{k:c[k] for k in ("total","current","fallback","undated")}}
def run():
 today=d.datetime.now(ZoneInfo("Asia/Tehran")).date().isoformat()
 case_days=["2024-03-20","2026-12-06",today,"2026-12-06"]
 tests=[]
 for x in case_days:
  try:
   j=get("/api/funds/compare?date="+x+"&view=compact&source=stored"+("&type=5" if x=="2026-12-06" else ""))
   tests.append({"date":x,"status":"ok",**inspect(x,j)})
  except Exception as e:tests.append({"date":x,"status":"failed","error":str(e)[:150]})
 try:
  b=get("/api/market-benchmarks/range?start=2024-03-20&end="+today)
  assert b["requestedStartDate"]=="2024-03-20" and b["requestedEndDate"]==today,"benchmark range"
  assert date(b["startDate"])<=date(b["requestedStartDate"]) and date(b["endDate"])<=date(today),"benchmark date"
  assert b["startValue"]>0 and b["endValue"]>0 and abs((b["endValue"]/b["startValue"]-1)*100-b["returnPct"])<1e-6,"benchmark arithmetic"
  tests.append({"benchmark":"TEDPIX","status":"ok","start":b["startDate"],"end":b["endDate"],"returnPct":b["returnPct"]})
 except Exception as e:tests.append({"benchmark":"TEDPIX","status":"failed","error":str(e)[:150]})
 r={"checked_at":d.datetime.now(UTC).isoformat(),"tests":tests}
 BASE.mkdir(parents=True,exist_ok=True)
 previous=BASE/"latest.json";before={}
 if previous.exists():
  try:before=json.loads(previous.read_text())
  except:pass
 failed=sum(x["status"]=="failed" for x in tests)
 r["consecutive_failed_runs"]=int(before.get("consecutive_failed_runs",0))+1 if failed else 0
 r["alert"]=r["consecutive_failed_runs"]>=2
 tmp=BASE/"latest.tmp";tmp.write_text(json.dumps(r,ensure_ascii=False));os.replace(tmp,previous)
 with (BASE/"daily.jsonl").open("a") as out:out.write(json.dumps(r,ensure_ascii=False)+"\n")
 print(json.dumps(r,ensure_ascii=False))
if __name__=="__main__":run()

