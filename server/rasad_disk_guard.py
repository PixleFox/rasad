#!/usr/bin/env python3
"""Daily bounded retention of known obsolete Rasad backups only."""
import argparse,datetime,fcntl,json,os,re,shutil,stat,subprocess,time
from pathlib import Path
P=argparse.ArgumentParser(); P.add_argument('--apply',action='store_true'); a=P.parse_args()
ROOT=Path('/var/backups'); NEST=ROOT/'rasad'; PG=NEST/'postgres-daily'; WEB=Path('/var/www'); WB=WEB/'rasad-backups'; STATE=Path('/var/lib/rasad-disk-guard')
MIN=.40; AGE=48*3600; NOW=time.time(); DEV=os.stat('/').st_dev

def disk():
 s=os.statvfs('/'); total=s.f_blocks*s.f_frsize; free=s.f_bavail*s.f_frsize
 return {'total_bytes':total,'available_bytes':free,'free_fraction':round(free/total,6)}
def cmd(args,timeout=30):
 return subprocess.run(args,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=timeout,check=False).returncode==0
def healthy():
 return {'nginx':cmd(['systemctl','is-active','--quiet','nginx']), 'postgresql':cmd(['systemctl','is-active','--quiet','postgresql']), 'origin':cmd(['curl','-fsS','--max-time','8','-o','/dev/null','-H','Host: ra100.ir','http://127.0.0.1/'],12)}
def record(value):
 print(json.dumps(value,ensure_ascii=False),flush=True)
 if a.apply:
  STATE.mkdir(mode=0o750,exist_ok=True)
  tmp=STATE/'latest.json.tmp';tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n');os.chmod(tmp,0o640);os.replace(tmp,STATE/'latest.json')
def safe(p,parent):
 if p.parent!=parent or p.is_symlink() or p.resolve().parent!=parent: return False
 s=p.lstat();return s.st_dev==DEV and s.st_mtime<NOW-AGE and (stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode))
def recent_pg():
 files=sorted(p for p in PG.iterdir() if re.fullmatch(r'rasad-\d{8}T\d{6}Z\.dump',p.name) and not p.is_symlink() and p.is_file())
 keep=files[-2:];assert len(keep)==2 and (PG/'latest.dump').resolve()==keep[-1], 'latest database backup is not safely identified'
 for p in keep:
  h=p.with_name(p.name+'.sha256');assert h.is_file() and not h.is_symlink()
  # The manifest is trusted only if its single hash names this same backup.
  parts=h.read_text().strip().split();assert len(parts)==2 and re.fullmatch(r'[0-9a-fA-F]{64}',parts[0]) and Path(parts[1].lstrip('*')).name==p.name
  import hashlib
  digest=hashlib.sha256()
  with p.open('rb') as f:
   for block in iter(lambda:f.read(1024*1024),b''):digest.update(block)
  assert digest.hexdigest()==parts[0].lower() and cmd(['pg_restore','-l',str(p)],90), 'recent database backup verification failed'
 return files,keep

def candidates():
 for b in (ROOT,NEST,PG,WEB,WB): assert b.resolve()==b and b.is_dir() and os.stat(b).st_dev==DEV
 with open('/proc/self/mountinfo') as f:
  assert not any(line.split()[4].startswith(('/var/backups/','/var/www/')) for line in f), 'nested mount detected'
 files,keep=recent_pg(); out=[]
 for p in ROOT.iterdir():
  if p.name.startswith('rasad-') and (p.is_dir() or p.suffix=='.tgz') and safe(p,ROOT): out.append(p)
 for p in NEST.iterdir():
  if p!=PG and safe(p,NEST):out.append(p)
 for p in files[:-2]:
  if safe(p,PG):out.append(p)
 for p in WEB.iterdir():
  if p.name.startswith('html.backup-') and p.is_dir() and safe(p,WEB):out.append(p)
 for p in WB.iterdir():
  if p.is_dir() and safe(p,WB):out.append(p)
 return sorted(out,key=lambda p:p.lstat().st_mtime),[x.name for x in keep]

def run():
 d={'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'mode':'apply' if a.apply else 'check','before':disk(),'removed':[],'minimum_free_fraction':MIN}
 try:
  if d['before']['free_fraction']>=MIN:
   d.update(status='healthy_no_cleanup',after=disk(),health=healthy());record(d);return 0 if all(d['health'].values()) else 1
  with open('/var/lock/rasad-home-release.lock','a') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
   paths,keep=candidates();d['eligible_count']=len(paths);d['retained_db']=keep
   print(json.dumps({'plan_count':len(paths),'before':disk(),'retained_db':keep,'first':[str(p) for p in paths[:5]]}),flush=True)
   if a.apply:
    for p in paths:
     if disk()['free_fraction']>=MIN:break
     if not safe(p,p.parent):continue
     if p.is_dir():shutil.rmtree(p)
     else:
      p.unlink()
      if p.parent==PG:
       ch=p.with_name(p.name+'.sha256')
       if safe(ch,PG) and ch.is_file():ch.unlink()
     d['removed'].append(str(p))
   d.update(after=disk(),health=healthy());d['status']='recovered' if d['after']['free_fraction']>=MIN else ('insufficient_safe_backups' if a.apply else 'dry_run')
  record(d);return 0 if d['status'] in ('recovered','dry_run') and all(d['health'].values()) else 1
 except Exception as e:
  d.update(status='blocked',error=str(e),after=disk(),health=healthy());record(d);return 1

if __name__=='__main__': raise SystemExit(run())
