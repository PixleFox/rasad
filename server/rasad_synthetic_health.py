#!/usr/bin/env python3
"""Rasad low-rate public synthetic checks. No request/body/user identifiers in output."""
import argparse, datetime as dt, fcntl, json, math, os, re, subprocess, sys
from pathlib import Path
from zoneinfo import ZoneInfo
UTC=dt.timezone.utc
HOST="https://ra100.ir"
PROBES={
 "home":("/", "html"),
 "calculator":("/investment-fund-profit-calculator/", "html"),
 "ranking":("/ranking/", "html"),
 "fixed_income":("/funds/fixed-income/", "html"),
 "managers":("/managers/", "html"),
 "live_flow":("/live-flow/", "html"),
 "map_snapshot":("/home-market-maps/snapshot.json", "snapshot"),
 "stored_compare":("/api/funds/compare?date=2026-12-06&view=compact&source=stored&type=5", "compare"),
}
ROTATE=("ranking","fixed_income","managers","live_flow")
HIST_DATE=dt.date(2026,12,6)
MARKER=b"\n__RASAD_PROBE_META__"
def iso_date(v):
 if not isinstance(v,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",v): raise ValueError("date_format")
 return dt.date.fromisoformat(v)
def json_object(body):
 try: d=json.loads(body)
 except (ValueError,UnicodeDecodeError): return None
 return d if isinstance(d,dict) else None
def check_body(kind,body,ctype,today,expected,max_age):
 if kind=="html":
  text=body.decode("utf-8","replace")
  good=("html" in ctype.lower() and bool(re.search(r"<title\b[^>]*>.+?</title>",text,re.I|re.S)) and bool(re.search(r'<div\b[^>]*id=["\x27]root["\x27]',text,re.I)) and "/assets/" in text)
  return ("ok" if good else "html_shell_invalid",{})
 if "json" not in ctype.lower(): return "json_content_type",{}
 d=json_object(body)
 if d is None: return "json_invalid",{}
 try: day=iso_date(d.get("date"))
 except (TypeError,ValueError): return "date_invalid",{}
 meta={"data_date":day.isoformat(),"age_calendar_days":(today-day).days}
 if day>today:return "date_future",meta
 items=d.get("items")
 if not isinstance(items,list) or not items or not all(isinstance(x,dict) for x in items):return "items_missing_or_empty",meta
 meta["rows"]=len(items)
 if kind=="snapshot":
  if not {"date","fetchedAt","savedAt","items"}<=d.keys():return "snapshot_schema",meta
  # Identity-only rows may not have a source observation. Numeric AUM always requires a real date.
  if not all({"id","name"}<=x.keys() and x.get("id") and x.get("name") for x in items):return "snapshot_row_schema",meta
  meta["type_present"]=sum("type" in x for x in items);meta["aum_present"]=sum("aum" in x for x in items);meta["manager_present"]=sum("manager" in x for x in items)
  meta["undated_empty"]=sum(not x.get("dataDate") and x.get("aum") is None for x in items)
  meta["missing_aum"]=sum(x.get("aum") is None for x in items)
  for x in items:
   value=x.get("aum"); row_date=x.get("dataDate")
   if value is not None:
    if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or value<0:return "snapshot_numeric_aum_invalid",meta
    if not row_date:return "snapshot_row_schema",meta
   if row_date:
    try: observed=iso_date(row_date)
    except (TypeError,ValueError):return "snapshot_row_date_invalid",meta
    if observed>today:return "snapshot_row_date_future",meta
  if not meta["type_present"] or not meta["aum_present"]:return "snapshot_key_column_missing",meta
  if expected is not None and day<expected:return "snapshot_before_expected_date",meta
  if (today-day).days>max_age:return "snapshot_age_guard",meta
  # Calendar age is informational; market-close/holiday expectations come from the verified operator-supplied date.
  return "ok",meta
 if kind=="compare":
  if not {"requestedDate","date","items","fetchedAt","coverage"}<=d.keys() or not isinstance(d["coverage"],dict):return "compare_schema",meta
  try: requested=iso_date(d["requestedDate"])
  except (TypeError,ValueError):return "requested_date_invalid",meta
  if requested!=HIST_DATE or day!=HIST_DATE:return "historical_date_mismatch",meta
  if not all({"name","_rasadDataDate","_rasadIdentityKey"}<=x.keys() for x in items):return "compare_row_schema",meta
  meta["regno_present"]=sum("regNo" in x for x in items);meta["netasset_present"]=sum("netAsset" in x for x in items)
  if not meta["netasset_present"]:return "compare_key_column_missing",meta
  c=d["coverage"]
  if not {"requestedDate","dataDate","total","current","fallback","undated","valid"}<=c.keys():return "compare_coverage_schema",meta
  if c.get("requestedDate")!=HIST_DATE.isoformat() or c.get("dataDate")!=HIST_DATE.isoformat():return "coverage_date_mismatch",meta
  counts=[c.get(k) for k in ("total","current","fallback","undated")]
  if not all(type(v) is int and v>=0 for v in counts) or counts[0]!=sum(counts[1:]) or counts[0]<len(items):return "coverage_count_mismatch",meta
  meta.update(coverage_total=counts[0],coverage_current=counts[1],coverage_fallback=counts[2],coverage_undated=counts[3])
  # 'valid' is a numeric row count or boolean, depending on API version. Only known false/zero is failure.
  if c.get("valid") is False or c.get("valid")==0:return "coverage_invalid",meta
  return "ok",meta
 return "unknown_probe_kind",meta
def fetch(key,timeout,expected,max_age):
 path,kind=PROBES[key]
 cmd=["curl","--silent","--show-error","--location","--max-redirs","2","--proto","=https","--proto-redir","=https",
  "--connect-timeout",str(min(4,timeout)),"--max-time",str(timeout),"--max-filesize","2097152","--compressed",
  "--user-agent","RasadSyntheticHealth/1.0","--write-out",
  "\n__RASAD_PROBE_META__%{http_code}\t%{time_starttransfer}\t%{time_total}\t%{size_download}\t%{content_type}\t%{url_effective}\n",HOST+path]
 row={"probe":key,"status":"failed","reason":"probe_exception","http":0,"ttfb_ms":None,"total_ms":None,"transfer_bytes":None}
 try:
  p=subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=timeout+3,check=False)
  body,mark,meta=p.stdout.rpartition(MARKER)
  if mark:
   parts=meta.decode("utf-8","replace").strip().split("\t",5)
   if len(parts)==6:
    http,ttfb,total,size,ctype,final=parts
    row.update(http=int(http),ttfb_ms=round(float(ttfb)*1000),total_ms=round(float(total)*1000),transfer_bytes=int(float(size)))
   else: ctype="";final=""
  else: ctype="";final=""
  if p.returncode:
   row["reason"]={6:"dns_failure",7:"connect_failure",28:"timeout",35:"tls_failure",47:"redirect_limit",60:"tls_certificate",63:"body_too_large"}.get(p.returncode,"curl_failure")
  elif row["http"]!=200:row["reason"]="http_non_200"
  elif not final.startswith(HOST+"/"):row["reason"]="unexpected_redirect"
  else:
   today=dt.datetime.now(ZoneInfo("Asia/Tehran")).date()
   reason,meta=check_body(kind,body,ctype,today,expected,max_age)
   row.update(meta)
   if reason=="ok":row.update(status="slow" if row["total_ms"]>5000 else "ok",reason="response_over_5s" if row["total_ms"]>5000 else "ok")
   else:row["reason"]=reason
 except subprocess.TimeoutExpired:row["reason"]="timeout"
 except (OSError,ValueError,TypeError):pass
 return row
def transition(old,row,stamp):
 old=old if isinstance(old,dict) else {}
 before=bool(old.get("active_alert"))
 failure=row["status"]=="failed"; slow=row["status"]=="slow"
 n=int(old.get("consecutive_failures",0))+1 if failure else 0
 sn=int(old.get("consecutive_slow",0))+1 if slow else 0
 active=n>=2
 event="alert_open" if active and not before else "alert_recovered" if before and not active else "none"
 result={"consecutive_failures":n,"consecutive_slow":sn,"active_alert":active,"last_checked_at":stamp,"last_status":row["status"],"last_reason":row["reason"],"last_success_at":old.get("last_success_at") if failure else stamp}
 if "data_date" in row:result["last_observed_date"]=row["data_date"]
 elif "last_observed_date" in old:result["last_observed_date"]=old["last_observed_date"]
 return result,event
def choose(now):
 # Fixed lightweight page and API probes; one of four extra pages rotates each interval.
 return ("home","calculator",ROTATE[(int(now.timestamp())//300)%len(ROTATE)],"map_snapshot","stored_compare")
def load_state(path):
 if not path.exists():return {}
 try:
  state=json.loads(path.read_text(encoding="utf-8"))
  return state if isinstance(state,dict) else {}
 except (ValueError,OSError) as exc:raise RuntimeError("state_unreadable") from exc
def atomic_json(path,obj):
 tmp=path.with_name("."+path.name+".tmp")
 fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
 with os.fdopen(fd,"w",encoding="utf-8") as f:
  json.dump(obj,f,ensure_ascii=False,separators=(",",":")); f.write("\n"); f.flush(); os.fsync(f.fileno())
 os.replace(tmp,path)
def log_line(path,obj):
 fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_APPEND,0o600)
 with os.fdopen(fd,"a",encoding="utf-8") as f:f.write(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n")
def self_test():
 today=dt.date(2026,12,23)
 base={"date":"2026-12-21","fetchedAt":"x","savedAt":"x","items":[{"id":"x","name":"x","type":1,"dataDate":"2026-12-21","aum":0}]}
 assert check_body("snapshot",json.dumps(base).encode(),"application/json",today,None,7)[0]=="ok"
 assert check_body("snapshot",json.dumps(base).encode(),"application/json",today,dt.date(2026,12,22),7)[0]=="snapshot_before_expected_date"
 assert check_body("snapshot",b"not JSON","application/json",today,None,7)[0]=="json_invalid"
 assert check_body("snapshot",json.dumps(dict(base,date="2026-12-24")).encode(),"application/json",today,None,7)[0]=="date_future"
 assert check_body("snapshot",json.dumps(dict(base,items=base["items"]+[{"id":"u","name":"unknown","dataDate":"2026-12-21"}])).encode(),"application/json",today,None,7)[0]=="ok"
 assert check_body("snapshot",json.dumps(dict(base,items=[])).encode(),"application/json",today,None,7)[0]=="items_missing_or_empty"
 identity={"id":"u","name":"unknown","type":21}
 test=lambda row:check_body("snapshot",json.dumps(dict(base,items=base["items"]+[row])).encode(),"application/json",today,None,7)
 assert test(identity)[0]=="ok" and test(identity)[1]["undated_empty"]==1
 assert test(dict(identity,aum=0))[0]=="snapshot_row_schema"
 assert test(dict(identity,aum=123,dataDate="2026-12-24"))[0]=="snapshot_row_date_future"
 assert test(dict(identity,aum=123,dataDate="garbage"))[0]=="snapshot_row_date_invalid"
 assert test(dict(identity,aum=-1,dataDate="2026-12-21"))[0]=="snapshot_numeric_aum_invalid"

 assert check_body("html",b"<html><title>ok</title><div id='root'></div><script src='/assets/main.js'></script></html>","text/html",today,None,7)[0]=="ok"
 assert check_body("html",b"<html><title>Gateway timeout</title></html>","text/html",today,None,7)[0]=="html_shell_invalid"
 c={"requestedDate":HIST_DATE.isoformat(),"date":HIST_DATE.isoformat(),"items":[{"regNo":"1","name":"x","netAsset":0,"_rasadDataDate":HIST_DATE.isoformat(),"_rasadIdentityKey":"id:1"}],"fetchedAt":"x","coverage":{"requestedDate":HIST_DATE.isoformat(),"dataDate":HIST_DATE.isoformat(),"total":1,"current":1,"fallback":0,"undated":0,"valid":1}}
 assert check_body("compare",json.dumps(c).encode(),"application/json",today,None,7)[0]=="ok"
 assert check_body("compare",json.dumps(dict(c,date="2026-12-05")).encode(),"application/json",today,None,7)[0]=="historical_date_mismatch"
 global_c=dict(c);global_c["coverage"]=dict(c["coverage"],total=10,current=7,fallback=2,undated=1)
 assert check_body("compare",json.dumps(global_c).encode(),"application/json",today,None,7)[0]=="ok"
 bad={"status":"failed","reason":"timeout"};good={"status":"ok","reason":"ok"}
 a,e=transition({},bad,"a");assert a["consecutive_failures"]==1 and e=="none"
 b,e=transition(a,bad,"b");assert b["consecutive_failures"]==2 and e=="alert_open"
 c,e=transition(b,bad,"c");assert c["consecutive_failures"]==3 and e=="none"
 d,e=transition(c,good,"d");assert not d["active_alert"] and d["consecutive_failures"]==0 and e=="alert_recovered"
 print(json.dumps({"self_test":"passed","network":False}))
def main():
 ap=argparse.ArgumentParser()
 ap.add_argument("--region",choices=("iran-origin","outside-cloud","local-test"),default="local-test")
 ap.add_argument("--state-dir",type=Path,default=Path("/var/lib/rasad-synthetic-health"))
 ap.add_argument("--timeout",type=int,choices=range(3,16),default=8)
 ap.add_argument("--expected-date",type=iso_date)
 ap.add_argument("--max-snapshot-age-days",type=int,choices=range(2,31),default=7)
 ap.add_argument("--dry-run",action="store_true",help="No state/log writes or outbound notifications")
 ap.add_argument("--self-test",action="store_true")
 ap.add_argument("--all",action="store_true")
 ap.add_argument("--only",nargs="+",choices=list(PROBES))
 args=ap.parse_args()
 if args.self_test:self_test();return 0
 now=dt.datetime.now(UTC); stamp=now.isoformat(timespec="seconds")
 keys=tuple(dict.fromkeys(args.only or (tuple(PROBES) if args.all else choose(now))))
 if not args.dry_run and args.region=="local-test":ap.error("persistent runs must specify real region")
 lock=None; state={}; region_dir=args.state_dir/args.region
 try:
  if not args.dry_run:
   region_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
   lock=os.open(region_dir/"lock",os.O_RDWR|os.O_CREAT,0o600)
   try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
   except BlockingIOError:print(json.dumps({"region":args.region,"status":"skipped_lock_busy","checked_at":stamp}));return 0
   state=load_state(region_dir/"state.json")
  rows=[]
  for key in keys:
   row=fetch(key,args.timeout,args.expected_date,args.max_snapshot_age_days)
   st,event=transition(state.get(key),row,stamp)
   row.update(consecutive_failures=st["consecutive_failures"],consecutive_slow=st["consecutive_slow"],active_alert=st["active_alert"],event=event)
   state[key]=st;rows.append(row)
  if not args.dry_run:
   atomic_json(region_dir/"state.json",state)
   log_line(region_dir/("probe-"+now.date().isoformat()+".jsonl"),{"checked_at":stamp,"region":args.region,"probes":rows})
   for p in region_dir.glob("probe-????-??-??.jsonl"):
    try:
     if (now.date()-iso_date(p.name[6:-6])).days>30:p.unlink()
    except (ValueError,OSError):pass
  print(json.dumps({"checked_at":stamp,"region":args.region,"dry_run":args.dry_run,"probes":rows,"active_alerts":sorted(k for k,v in state.items() if v.get("active_alert"))},ensure_ascii=False,separators=(",",":")))
  return 2 if any(v.get("active_alert") for v in state.values()) else 1 if any(x["status"]=="failed" for x in rows) else 0
 finally:
  if lock is not None:os.close(lock)
if __name__=="__main__":sys.exit(main())

