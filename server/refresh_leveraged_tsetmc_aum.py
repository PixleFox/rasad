#!/usr/bin/env python3
"""Refresh dated whole-fund net assets for leveraged funds directly from TSETMC."""
import json,math,urllib.request
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from db import connect
from tsetmc_fund_store import ensure_schema,aum_day

URL="https://cdn.tsetmc.com/api/Fund/GetFunds/22"
HEADERS={"User-Agent":"Mozilla/5.0","Accept":"application/json","Referer":"https://www.tsetmc.com/"}

def main():
    today=datetime.now(ZoneInfo("Asia/Tehran")).date().isoformat()
    now=datetime.now(timezone.utc).isoformat()
    req=urllib.request.Request(URL,headers=HEADERS)
    with urllib.request.urlopen(req,timeout=20) as response:
        data=json.load(response)
    rows={}
    for x in data.get("funds",[]):
        try:
            reg=str(int(x["regNo"])); value=float(x["netAsset"]); day=aum_day(x.get("recordDate"),today)
            if x.get("fixIncome")!=22 or not day or not math.isfinite(value) or value<=0 or reg=="0":continue
            if reg in rows:raise RuntimeError("Ambiguous TSETMC registration number "+reg)
            rows[reg]=(day,value)
        except (ValueError,TypeError,KeyError):continue
    if not rows:raise RuntimeError("Empty leveraged fund catalog; previous data preserved")
    with connect() as db:
        ensure_schema(db)
        changes=[]
        for reg,(day,value) in rows.items():
            prev=db.execute("SELECT net_asset_rial FROM fund_tsetmc_whole_aum WHERE reg_no=? AND report_date=?",(reg,day)).fetchone()
            if not prev or prev["net_asset_rial"]!=value:changes.append(day)
            db.execute("""INSERT INTO fund_tsetmc_whole_aum(reg_no,report_date,net_asset_rial,fetched_at) VALUES(?,?,?,?)
            ON CONFLICT(reg_no,report_date) DO UPDATE SET net_asset_rial=excluded.net_asset_rial,fetched_at=excluded.fetched_at""",(reg,day,value,now))
        if changes:
            db.execute("DELETE FROM fipiran_compare_cache WHERE requested_date>=?",(min(changes),))
        db.commit()
    print(json.dumps({"source":URL,"count":len(rows),"changed":len(changes),"report_dates":{r:v[0] for r,v in rows.items()}},ensure_ascii=False),flush=True)
if __name__=="__main__":main()
