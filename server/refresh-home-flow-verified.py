import subprocess,json,collections,datetime,importlib.util,urllib.request,concurrent.futures,os,sys,pathlib,fcntl,tempfile,math
spec=importlib.util.spec_from_file_location('r','/opt/rasad/refresh-home-flow.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
now=datetime.datetime.now(datetime.timezone.utc);local=now.astimezone(m.TEHRAN);day=local.date().isoformat();session=day.replace('-','')
if '--force' not in sys.argv and not (local.weekday() in (5,6,0,1,2) and 510<=local.hour*60+local.minute<1435):sys.exit(0)
groups=m.universe(m.get('/api/funds/compare?date='+day+'&view=compact',timeout=15)['items']);codes=set().union(*groups.values())
def get(p,base='https://cdn.tsetmc.com/api/'):
 with urllib.request.urlopen(urllib.request.Request(base+p,headers={'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'}),timeout=12) as x:return json.load(x)
watchpath='ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B%5D=1&paperTypes%5B%5D=2&paperTypes%5B%5D=3&paperTypes%5B%5D=4&paperTypes%5B%5D=5&paperTypes%5B%5D=6&paperTypes%5B%5D=7&paperTypes%5B%5D=8&showTraded=false&withBestLimits=false&hEven=0&RefID=0'
def pair(base):
 with concurrent.futures.ThreadPoolExecutor(2) as ex:
  c=ex.submit(get,'ClientType/GetClientTypeAll',base)
  w=ex.submit(get,watchpath,base)
  cr={str(x['insCode']):x for x in c.result()['clientTypeAllDto']}
  wr={str(x['insCode']):x for x in w.result()['marketwatch']}
  if len(cr)<500 or len(wr)<1000:raise ValueError('incomplete source pair')
  return cr,wr
def guard_pair(cdata,wdata,bd):
 audit={};tlocal=datetime.datetime.now(datetime.timezone.utc).astimezone(m.TEHRAN)
 # Check the actively traded ETF cohorts, not commodities before their session.
 during=tlocal.weekday() in (5,6,0,1,2) and 545<=tlocal.hour*60+tlocal.minute<745
 for t in (4,6,21,22):
  ids=set().union(*(v for (k,_),v in groups.items() if k==t))
  cv=wv=pv=0;times=[]
  for i in ids:
   C=cdata.get(i) or {};W=wdata.get(i) or {};P=(bd.get(i) or {}).get('closingPriceInfo') or {}
   cv+=sum(float(C.get(k) or 0) for k in ('buy_I_Volume','buy_N_Volume','buy_DDD_Volume'))
   w=float(W.get('qtj') or 0);wv+=w
   if str(P.get('dEven'))==session:pv+=float(P.get('qTotTran5J') or 0)
   if w>0:
    h=int(W.get('hEven') or 0);hh=h//10000;mm=h//100%100;ss=h%100
    if 0<=hh<24 and 0<=mm<60 and 0<=ss<60:times.append(hh*3600+mm*60+ss)
  latest=max(times,default=0);cur=tlocal.hour*3600+tlocal.minute*60+tlocal.second
  ratio=cv/max(wv,pv,1)
  audit[str(t)]={'latestTradeTime':latest,'clientVolumeRatio':round(ratio,4)}
  if during and max(pv,wv)>0 and (not latest or cur-latest>240 or latest-cur>60 or ratio<.65 or ratio>2):
   raise ValueError(f'cohort {t} stale price/client pair; {audit[str(t)]}')
  if during and max(pv,wv,cv)==0:raise ValueError(f'active cohort {t} has no market activity')
 return audit
with concurrent.futures.ThreadPoolExecutor(2) as ex:
 b=ex.submit(m.get,'/api/tsetmc/batch',{'insCodes':sorted(codes),'view':'flow'},45)
 first=ex.submit(pair,'https://cdn.tsetmc.com/api/')
 batch=b.result()['items']
 try:
  cs,ws=first.result();audit=guard_pair(cs,ws,batch);origin='direct'
 except Exception as e:
  print('primary pair rejected:',repr(e),flush=True)
  cs,ws=pair('https://ra100.ir/tsetmc/');audit=guard_pair(cs,ws,batch);origin='verified-proxy'
print('pair',origin,audit,flush=True)
owners=collections.Counter(c for ids in groups.values() for c in ids)
vals={};stats=collections.Counter()
for code in codes:
 if owners[code]!=1:continue
 P=(batch.get(code) or {}).get('closingPriceInfo') or {}
 C=cs.get(code);W=ws.get(code)
 if str(P.get('dEven'))!=session:stats['undated']+=1;continue
 if C is not None and W is not None and float(W.get('py') or 0)==float(P.get('priceYesterday') or 0):
  if any(C.get(k) is None for k in ('buy_I_Volume','buy_N_Volume','sell_I_Volume','sell_N_Volume')):continue
  bi,bn,si,sn=[float(C[k]) for k in ('buy_I_Volume','buy_N_Volume','sell_I_Volume','sell_N_Volume')]
  b=bi+bn+float(C.get('buy_DDD_Volume') or 0);s=si+sn
  v=float(W.get('qtj') or 0);cap=float(W.get('qtc') or 0)
  # Official client volume may be revised after closing while watch volumes lag. Never replace a newer client cohort with older cached volumes solely due to that mismatch.
  if min(bi,bn,si,sn)<0 or abs(b-s)>0.01:continue
  pv=float(P.get('qTotTran5J') or 0);pcap=float(P.get('qTotCap') or 0)
  # During trading the all-symbol watch may lag individual quotes or show the opening placeholder.
  # Use a valid same-day matched-volume quote when available; choose the closest observed turnover volume.
  # The client net is authoritative for the contemporaneous global response, including a real zero.
  if b==0:
   if v==0 and pv==0 and cap==0 and pcap==0:n=0
   else:continue
  elif bi==si:n=0
  else:
   candidates=[(abs(q-b),q,amount) for q,amount in ((v,cap),(pv,pcap)) if q>0 and amount>0]
   if not candidates:continue
   _,q,amount=min(candidates)
   n=(bi-si)*amount/q/1e10
  if not math.isfinite(n):continue
  vals[code]=n;stats['global']+=1
 elif float(P.get('qTotTran5J') or 0)==float(P.get('qTotCap') or 0)==0:
  D=(batch.get(code) or {}).get('clientType') or {}
  if D.get('buy_I_Volume')==D.get('sell_I_Volume')==0:
   vals[code]=0;stats['dated zero']+=1
 # No historical or undated active client fallback.
cats={}
for (typ,sym),boards in groups.items():
 v=[vals[c] for c in boards if c in vals];a=cats.setdefault(typ,[0,0,0,0,0]);a[4]+=1
 if not v:continue
 n=sum(v);a[0]+=max(n,0);a[1]+=max(-n,0);a[2]+=n;a[3]+=1
print('stats',stats,'counts',len(vals),len(codes),flush=True)
for k,v in cats.items():print(k,*[round(x,3) for x in v],flush=True)
assert len(codes)>200 and len(vals)/len(codes)>=.90 and cats[4][3]==cats[4][4],'incomplete current snapshot'
assert all(v[3]==v[4] for k,v in cats.items() if k in (4,5,6,7,13,18,21,22,23,24)), "visible category incomplete"
categories=[{'type':k,'label':m.LABELS.get(k,'سایر'),'inflow':v[0],'outflow':v[1],'net':v[2]} for k,v in cats.items() if v[3]]
categories.sort(key=lambda r:r['inflow']+r['outflow'],reverse=True)
snapshot={'version':2,'source':'tsetmc-client-dated-estimate','receivedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'requested':len(codes),'available':len(vals),'sessionDate':session,'sessions':[session],'undated':0,'feedAudit':{'origin':origin,'cohorts':audit},'partial':len(vals)<len(codes),'categories':categories,'summary':{k:sum(r[k] for r in categories) for k in ['inflow','outflow','net']}}
out=pathlib.Path('/var/www/html/data/home-flow/latest.json')
if '--apply' in sys.argv:
 with open('/var/www/html/data/home-flow/.snapshot.lock','a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX)
  prior=json.loads(out.read_text()) if out.exists() else {}
  if str(prior.get('sessionDate',''))>session or (prior.get('sessionDate')==session and prior.get('available',0)>len(vals)):raise ValueError('new snapshot less current or less complete')
  fd,temp=tempfile.mkstemp(prefix='.home-flow-verified-',dir=out.parent)
  with os.fdopen(fd,'w') as f:json.dump(snapshot,f,ensure_ascii=False,separators=(',',':'),allow_nan=False);f.flush();os.fsync(f.fileno())
  os.chmod(temp,0o644);os.replace(temp,out)
  print('PUBLISHED',snapshot['sessionDate'],snapshot['available'],snapshot['requested'],snapshot['summary'],flush=True)
else: print('DRY',snapshot['summary'],flush=True)

