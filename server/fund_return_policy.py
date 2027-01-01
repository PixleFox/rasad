"""Rasad owner policy: comparable dated NAV first, adjusted closing second."""
from datetime import date
import math
from fund_unit_adjustments import adjustment_factor,suspected_unit_action

def positive(v):
    try:
        v=float(v)
        return v if math.isfinite(v) and v>0 else None
    except (ValueError,TypeError):return None

def observed(day, requested, max_age=14):
    try:
        d=date.fromisoformat(str(day or '')[:10])
        r=date.fromisoformat(str(requested or '')[:10])
        return d.isoformat() if 0<=(r-d).days<=max_age else None
    except (ValueError,TypeError):return None

def candidates(item,requested):
    nav_age=14
    if str(item.get('regNo') or '')=='12093' and '2026-11-15' <= str(requested or '')[:10] <= '2026-12-20':
        nav_age=3
    day=observed(item.get('_rasadNavDate') or item.get('date') or item.get('_rasadDataDate'),requested,nav_age)
    out={}
    if day:
        # Never compare issuance NAV with redemption NAV. Use the same class and NAV field.
        for field in ('cancelNav','statisticalNav','issueNav'):
            v=positive(item.get(field))
            if v:out[field]=(v,day,item.get('_rasadNavSource') or 'fipiran',positive(item.get('_rasadFlowUnits') or item.get('investedUnits')))
    m=item.get('_rasadMarketReturnValue')
    mday=item.get('_rasadMarketReturnDate')
    mb=item.get('_rasadMarketReturnBasis')
    if not m and item.get('_rasadReturnSource')=='tsetmc-market':
        m,mday,mb=item.get('_rasadReturnValue'),item.get('_rasadReturnDate'),item.get('_rasadReturnBasis')
    if mb=='adjusted-index' and positive(m) and observed(mday,requested) and (float(m)!=1 or out or positive(item.get('fundSize') or item.get('netAsset'))):
        out['market']=(positive(m),str(mday)[:10],'tsetmc-market',None)
    return out

def pair(start,end,start_day,end_day):
    a,b=candidates(start,start_day),candidates(end,end_day)
    for k in ('cancelNav','statisticalNav','issueNav','market'):
        if k not in a or k not in b:continue
        sv,sd,_,su=a[k];ev,ed,_,eu=b[k]
        if sd>=ed:continue
        factor=1
        if k!='market':
            fid=end.get('_rasadIdentityKey') or ('ins:'+str(end['insCode']) if end.get('insCode') else '')
            factor=adjustment_factor(fid,sd,ed)
            if factor==1 and suspected_unit_action(su,eu,sv,ev):continue
        # A constant NAV of a distributing fund is NAV price change, not total return.
        return {'value':(ev*factor/sv-1)*100,'start':sd,'end':ed,
                'basis':'adjusted-index' if k=='market' else 'raw-nav',
                'source':'tsetmc-market' if k=='market' else 'nav-'+k,
                'navField':None if k=='market' else k}
    return None

def normalize(item, requested=None):
    item=dict(item)
    requested=requested or item.get('_rasadRequestedDate') or item.get('_rasadDataDate') or item.get('date')
    data=candidates(item,requested)
    if requested: item['_rasadRequestedDate']=requested
    market=data.get('market')
    if market:
        item.update(_rasadMarketReturnValue=market[0],_rasadMarketReturnDate=market[1],_rasadMarketReturnBasis='adjusted-index')
    chosen=next((k for k in ('cancelNav','statisticalNav','issueNav','market') if k in data),None)
    if chosen:
        val,day,src,_=data[chosen]
        basis='adjusted-index' if chosen=='market' else 'raw-nav'
        src='tsetmc-market' if chosen=='market' else 'nav-'+chosen
        item.update(_rasadReturnValue=val,_rasadReturnDate=day,_rasadReturnSource=src,_rasadReturnBasis=basis)
    else:
        item.update(_rasadReturnValue=None,_rasadReturnDate=None,_rasadReturnSource=None,_rasadReturnBasis=None)
    obs=dict(item.get('_rasadFieldObservations') or {})
    obs['return']={'source':item.get('_rasadReturnSource'),'date':item.get('_rasadReturnDate'),'maxAgeDays':14,
       'ageDays':(date.fromisoformat(requested)-date.fromisoformat(item['_rasadReturnDate'])).days if chosen else None,
       'eligible':bool(chosen)}
    if '_rasadFieldObservations' in item: item['_rasadFieldObservations']=obs
    return item
