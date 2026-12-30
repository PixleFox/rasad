import datetime,json,math,os,pathlib,subprocess,urllib.request
from zoneinfo import ZoneInfo
now=datetime.datetime.now(datetime.timezone.utc);local=now.astimezone(ZoneInfo('Asia/Tehran'))
out=pathlib.Path('/var/lib/rasad-flow-health/latest.json')
errors=[];age=None;date=None;count=None
try:
 with urllib.request.urlopen(urllib.request.Request('https://ra100.ir/data/home-desktop-flow.json?v='+str(int(now.timestamp())),headers={'Cache-Control':'no-cache'}),timeout=12) as res:d=json.load(res)
 date=d['sessionDate'];age=(now-datetime.datetime.fromisoformat(d['receivedAt'])).total_seconds();count=d['available']
 market=local.weekday() in (5,6,0,1,2) and 515<=local.hour*60+local.minute<1435
 if market and (date!=local.strftime('%Y%m%d') or age>240 or age< -30):errors.append('stale or invalid snapshot')
 if count<.9*d['requested']:errors.append('coverage regression')
 if local.weekday() in (5,6,0,1,2) and 545<=local.hour*60+local.minute<745:
  audit=(d.get('feedAudit') or {}).get('cohorts') or {}
  sec=local.hour*3600+local.minute*60+local.second
  for k in ('4','6','21','22'):
   a=audit.get(k) or {};latest=a.get('latestTradeTime',0);ratio=a.get('clientVolumeRatio',0)
   if not latest or sec-latest>300 or latest-sec>60 or not .65<=ratio<=2:errors.append('stale or inconsistent source cohort '+k)
 for c in d['categories']:
  if not all(math.isfinite(float(c[k])) for k in ('inflow','outflow','net')) or min(c['inflow'],c['outflow'])<0 or abs(c['net']-(c['inflow']-c['outflow']))>.0001:errors.append('category reconciliation failed')
 for k in ('inflow','outflow','net'):
  if abs(d['summary'][k]-sum(c[k] for c in d['categories']))>.0001:errors.append('summary reconciliation failed')
 if not subprocess.run(['systemctl','is-active','--quiet','rasad-home-flow.timer']).returncode==0:errors.append('producer timer inactive')
except Exception as e:errors.append(str(e))
state={'checkedAt':now.isoformat(),'snapshotDate':date,'ageSeconds':age,'covered':count,'status':'error' if errors else 'ok','errors':errors}
out.parent.mkdir(exist_ok=True)
tmp=out.with_suffix('.tmp');tmp.write_text(json.dumps(state));os.replace(tmp,out)
print(json.dumps(state),flush=True)
if errors:
 subprocess.run(['systemctl','start','--no-block','rasad-home-flow.service'],check=False)
 raise SystemExit(1)

