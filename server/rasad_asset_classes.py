"""Public Codal asset-class exposure, using one report and one denominator."""
import json,re,math,statistics,hashlib
from pathlib import Path
from functools import lru_cache
from codal_gold_portfolio import read_xlsx,normalize_text,_as_number,DERIVATIVE_PATTERN
from codal_leveraged_portfolio import _header_map,_row_value,is_non_holding_label
ROOT=Path('/var/lib/rasad/leveraged-portfolios/raw').resolve()
CLASSES={'equity':'سهام و حق تقدم','deposit':'سپرده بانکی','bond':'اوراق درآمد ثابت','fund':'واحدهای صندوق‌های سرمایه‌گذاری','commodity':'طلا و گواهی سپرده کالایی','derivative':'اوراق اختیار معامله و مشتقه','other':'سایر دارایی‌های تفکیک‌نشده'}
def number(v):
    x=_as_number(v)
    return float(x) if isinstance(x,(int,float)) and math.isfinite(x) else None
def nt(v):return normalize_text(v)
def key(s):return ''.join(c for c in nt(s) if c.isalnum()).lower()
def nonlabel(x):return not x or is_non_holding_label(x) or x in {'-','.....','ریال','تعداد','درصد','فروش'} or x.startswith('نقل ') or x.startswith('صندوق سرمایه گذاری اهرمی')
def validnum(v):return isinstance(v,(int,float)) and math.isfinite(v)
def row_item(label,value,quantity,weight,sheet,row,**extra):return {'name':label,'marketValue':value,'quantity':quantity,'reportedWeightRaw':weight,'sheet':sheet,'row':row,**extra}
def security_class(name):
    if re.search(r'اختیار|قرارداد|(?<!\w)آتی(?!\w)|فیوچر|سررسید|قیمت اعمال',name) or re.search(r'اختیار[ خف]|اوراق تبعی',name):return 'derivative'
    if any(t in name.lower() for t in ('شمش طلا','شمش نقره','گواهی سپرده کالایی','goldbar','گواهی شمش','سکه طلا')):return 'commodity'
    return 'equity'
def infer_den(rows,scale_hint=None):
    if not rows:return None
    samples=[(x['marketValue'],x['reportedWeightRaw']) for x in rows if x['marketValue'] and x['marketValue']>0 and x['reportedWeightRaw'] and x['reportedWeightRaw']>0]
    if not samples:return None
    # Prefer large positions. The unit scale follows the equity report, or the expected reference denominator.
    samples=sorted(samples,reverse=True)[:12]
    base=statistics.median(v/w for v,w in samples)
    if scale_hint:
        return min((base,base*100),key=lambda d:abs(math.log(d/scale_hint)))
    scale=100 if max(w for _,w in samples)>1.5 else 1
    return base*scale
def find_header(rows,kind):
    for i,row in enumerate(rows[:19]):
        words=[nt(v) for v in row]
        pct=next((k for k,t in enumerate(words) if re.search(r'درصد.*(?:کل|دارایی)',t)),None)
        if kind=='deposit':
            vals=[k for k,t in enumerate(words) if t=='مبلغ']
            if pct is not None and len(vals)>=2:return i,0,vals[-1],None,pct
        else:
            vals=[k for k,t in enumerate(words) if ('خالص ارزش' in t and 'تعدیل' not in t)]
            qtys=[k for k,t in enumerate(words) if t in {'تعداد','تعداد واحد'}]
            if len(vals)>=2 and qtys and (pct is not None or kind=='commodity'):
                value=vals[-1];q=qtys[-1]
                # The final report's quantity is immediately before the final two valuation columns.
                # Special sheet جهش / صندوق omits its quantity header; period date marks the column.
                for row2 in rows[max(0,i-3):i]:
                    dates=[j for j,t in enumerate(row2) if re.fullmatch(r'14\d{2}/\d{2}/\d{2}',nt(t))]
                    if dates:
                        latest=dates[-1]
                        if q<latest<value:q=latest
                # Fund sheet header may contain a blank final quantity (جهش).
                if kind=='fund' and q<value-4:q=value-3
                label=next((k for k,t in enumerate(words) if t in {'شرکت','نام شرکت','نام اوراق','نام سپرده کالایی','صندوق','گواهی سپرده بانکی'}),0)
                return i,label,value,q,pct
    return None
def extract_secondary(sheet,kind):
    rows=sheet['rows'];cols=find_header(rows,kind);out=[]
    if not cols:return out
    i,label,value,q,pct=cols
    for j,row in enumerate(rows[i+1:],i+2):
        name=nt(_row_value(row,label))
        if not name and kind=='deposit':name=nt(_row_value(row,label+1))
        if nonlabel(name) or '.....' in name:continue
        v=number(_row_value(row,value));qty=number(_row_value(row,q));w=number(_row_value(row,pct))
        if v is None or v<=0:continue
        out.append(row_item(name,v,qty,w,sheet['name'],j))
    return out
def positions(sheet):
    out=[]; cols=None; rows=sheet['rows']
    for i,row in enumerate(rows):
        words=[nt(v) for v in row]
        q=[k for k,t in enumerate(words) if 'تعداد اوراق' in t]
        if len(q)>=2:
            label=next((k for k,t in enumerate(words) if t in {'نام سهام','نام سهم'}),0)
            st=[k for k,t in enumerate(words) if t=='قیمت اعمال'];expiry=[k for k,t in enumerate(words) if t=='تاریخ اعمال']
            pos=[k for k,t in enumerate(words) if t in {'نوع موقعیت','نوع موفقیت'}];types=[k for k,t in enumerate(words) if t=='نوع اختیار']
            cols=(label,q[-1],st[-1] if st else None,expiry[-1] if expiry else None,pos[-1] if pos else None,types[-1] if types else None);continue
        if not cols:continue
        label,q,strike,expiry,pos,typ=cols
        name=nt(_row_value(row,label));amount=number(_row_value(row,q))
        if nonlabel(name) or amount is None or amount==0:continue
        out.append(row_item(name,None,amount,None,sheet['name'],i+1,strike=number(_row_value(row,strike)),expiry=nt(_row_value(row,expiry)),position=nt(_row_value(row,pos)),optionType=nt(_row_value(row,typ))))
    return out
@lru_cache(maxsize=24)
def _extract(pathstr,sha,symbol,report_date,source):
    p=Path(pathstr).resolve()
    if not p.is_relative_to(ROOT) or not p.is_file():raise ValueError('raw report missing')
    if sha and hashlib.sha256(p.read_bytes()).hexdigest()!=sha:raise ValueError('source checksum mismatch')
    sheets=read_xlsx(p);groups={k:[] for k in CLASSES};equity_all=[];positions_all=[];gross_explicit=[];stock_sheet=None;basis='درصد به کل دارایی‌ها'
    for sh in sheets:
        name=nt(sh['name'])
        if name=='سهام':
            cols,end=_header_map(sh['rows'])
            if not cols:continue
            stock_sheet=sh
            if any('خالص ارزش دارایی' in nt(_row_value(row,cols.get('assetPct'))) for row in sh['rows'][:end+1]):basis='درصد به خالص ارزش دارایی‌ها'
            for i,row in enumerate(sh['rows'][end+1:],end+2):
                label=nt(_row_value(row,cols.get('label')));qty=number(_row_value(row,cols.get('quantity')));v=number(_row_value(row,cols.get('marketValue')));w=number(_row_value(row,cols.get('assetPct')))
                if nonlabel(label) or not (qty and qty>0) or v is None or v<0:continue
                item=row_item(label,v,qty,w,sh['name'],i)
                equity_all.append(item);groups[security_class(label)].append(item)
            # Exact explicit denominator if listed in current equity sheet.
            for row in sh['rows'][:16]:
                for k,v in enumerate(row):
                    if nt(v) in {'کل دارایی','کل دارایی ها','جمع دارایی ها'}:
                        for z in range(max(0,k-2),k+2):
                            d=number(_row_value(row,z))
                            if d and d>1e10:gross_explicit.append(d)
        elif name in {'سپرده'}:groups['deposit']+=extract_secondary(sh,'deposit')
        elif name in {'اوراق'}:groups['bond']+=extract_secondary(sh,'bond')
        elif name in {'واحدهای صندوق','صندوق'}:groups['fund']+=extract_secondary(sh,'fund')
        elif name in {'سپرده کالایی','سرمایه گذاری کالایی و سایر','شمش'}:groups['commodity']+=extract_secondary(sh,'commodity')
        elif name=='گواهی سپرده':
            # Bank certificates differ from commodity certificates.
            kind='commodity' if any('کالایی' in nt(v) for row in sh['rows'][:9] for v in row) else 'bond'
            groups[kind]+=extract_secondary(sh,kind)
        elif name in {'اوراق مشتقه','اوراق اختیار معامله'}:positions_all+=positions(sh)
    if not equity_all:raise ValueError('equity rows missing')
    base=infer_den(equity_all)
    if not base:raise ValueError('asset denominator missing')
    # Prefer a stated gross total or a gross-weight denominator from the bank schedule if the equity sheet uses NAV.
    if gross_explicit:
        den=min(gross_explicit,key=lambda d:abs(d-base));method='کل دارایی درج‌شده در فایل کدال'
    elif 'خالص' in basis:
        bankden=infer_den(groups['deposit'],base)
        if bankden and .85*base<bankden<1.3*base:den=bankden;method='مبنای کل دارایی از ستون درصد سپرده بانکی'
        else:den=base;method='مبنای خالص ارزش دارایی در گزارش؛ کل دارایی ناخالص در دسترس نبود'
    else:
        den=base;method='محاسبه مبنای کل دارایی از ارزش و درصد گزارش‌شده سهام'
        # If percentages are explicitly rounded and a total row gives an accurate aggregate, use it.
        for rr in stock_sheet['rows']:
            cols,end=_header_map(stock_sheet['rows'])
            if nt(_row_value(rr,cols.get('label')))!='جمع':continue
            v=number(_row_value(rr,cols.get('marketValue')));w=number(_row_value(rr,cols.get('assetPct')))
            if v and w and w>1.5:
                candidate=v*100/w
                if .995*den<candidate<1.005*den:den=candidate;method='مبنای ارزش و درصد جمع جدول سهام'
    seen={key(x['name']) for x in groups['derivative']}
    # Position disclosure has no market value: show the contract counts, but do not assume cost or valuation.
    for p0 in positions_all:
        k=key(p0['name'])
        if k in seen:
            row=next(x for x in groups['derivative'] if key(x['name'])==k)
            for attr in ('strike','expiry','position','optionType'):
                if p0.get(attr) not in (None,''):row[attr]=p0[attr]
        else:
            seen.add(k);groups['derivative'].append(p0)
    # Use common denominator to keep all categories consistent; no invented allocation for residual.
    total=0;out=[]
    for cls in CLASSES:
        if cls=='other':continue
        items=groups[cls]
        if not items:continue
        # The secondary sheets may repeat the same security in the equity sheet only for commodity; avoid exact duplicates.
        unique=[];keys=set()
        for x in items:
            k=(key(x['name']),x['marketValue'],x['quantity'])
            if k in keys:continue
            keys.add(k);unique.append(x)
        items=unique
        for x in items:
            v=x['marketValue'];x['weight']=100*v/den if v is not None else None
        value=sum(x['marketValue'] or 0 for x in items);pct=100*value/den;total+=pct
        out.append({'id':cls,'label':CLASSES[cls],'value':pct,'marketValue':value,'items':sorted(items,key=lambda x:x['marketValue'] if x['marketValue'] is not None else -1,reverse=True)})
    if total>100.15:raise ValueError('reported asset sum exceeds common denominator')
    remaining=max(0,100-total)
    if remaining>0.000001:out.append({'id':'other','label':CLASSES['other'],'value':remaining,'marketValue':den*remaining/100,'items':[]})
    return {'symbol':symbol,'reportEndDate':report_date,'sourceUrl':source,'totalAssets':den,'basis':method,'classes':sorted(out,key=lambda x:x['value'],reverse=True),'classifiedPct':total,'residualPct':remaining}
def from_record(record):
    r=json.loads(record['payload_json'])
    if r.get('status')!='ok' or not r.get('rawFile'):raise ValueError('report missing')
    return _extract(r['rawFile'],r.get('sha256',''),r['symbol'],r['reportEndDate'],r['sourceUrl'])
