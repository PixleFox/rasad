"""Publish date-stamped HTML snapshots for interactive fund pages.

Uses stored Rasad data only. The same HTML is served to every visitor. Existing
assets and interactive UI are not changed, and failed refreshes keep prior data.
"""
import argparse
import html
import json
import math
import os
import re
import tempfile
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Tehran")
FA = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
START, END = "<!-- rasad-source-snapshot:start -->", "<!-- rasad-source-snapshot:end -->"


def text(value):
    return html.escape(str(value if value is not None else "—"))


def localized(value):
    return text(value).translate(FA)


def finite(value):
    if isinstance(value, bool):
        return None
    try:
        value = float(value)
        return value if math.isfinite(value) else None
    except (ValueError, TypeError):
        return None


def percent(value):
    return "—" if value is None else f"{value:.2f}".replace(".", "٫").translate(FA) + "٪"


def https_link(url, label, allowed=None):
    parsed = urlsplit(str(url or ""))
    if parsed.scheme != "https" or not parsed.hostname or (allowed and parsed.hostname not in allowed):
        return text(label)
    return f'<a href="{text(url)}" style="color:#67e8f9">{text(label)}</a>'


def get_json(base, path, **query):
    url = base.rstrip("/") + path + ("?" + urlencode(query) if query else "")
    with urlopen(Request(url, headers={"Accept": "application/json", "Host": "ra100.ir"}), timeout=12) as response:
        return json.load(response)


def snapshot(title, note, headings, rows, provenance):
    columns = "".join(f'<th scope="col" style="padding:6px;text-align:right">{text(s)}</th>' for s in headings)
    table_rows = "".join(
        "<tr>" + f'<th scope="row" style="padding:6px;text-align:right">{row[0]}</th>'
        + "".join(f'<td style="padding:6px">{cell}</td>' for cell in row[1:]) + "</tr>"
        for row in rows
    )
    return f'''{START}
<section data-rasad-source-snapshot aria-labelledby="rasad-source-snapshot-heading"
 style="margin-block:16px;max-width:850px;padding:12px 14px;border:1px solid #283644;border-radius:12px;background:#0d1422;color:#e2e8f0;font-size:13px;line-height:1.75">
  <h2 id="rasad-source-snapshot-heading" style="margin:0;font-size:16px;color:#fff">{text(title)}</h2>
  <p style="margin:5px 0">{note}</p>
  <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">
    <thead style="border-bottom:1px solid #334155"><tr>{columns}</tr></thead><tbody>{table_rows}</tbody>
  </table></div>
  <p style="margin:6px 0 0;color:#c2cddd">{provenance}</p>
</section>
{END}'''


def gold_snapshot(base, funds):
    reports = get_json(base, "/api/gold-portfolios/latest")["rows"]
    underlying = get_json(base, "/api/gold-underlying-bubbles")
    bar, coin = (finite(underlying.get(key)) for key in ("goldBarBubblePct", "goldCoinBubblePct"))
    by_id = {str(row["fundId"]): row for row in reports if row.get("fundId") and row.get("symbol")}
    eligible = {}
    for row in funds:
        code = str(row.get("insCode") or "")
        report = by_id.get(str(row.get("regNo")))
        if (str(row.get("fundType")) == "5" and row.get("typeOfInvest") == "Negotiable"
                and code.isdigit() and report):
            eligible[code] = report
    if not eligible or bar is None or coin is None:
        raise ValueError("gold source incomplete")
    quality = get_json(base, "/api/tsetmc-quality-cache", insCodes=",".join(sorted(eligible)))
    dated = []
    for code, timestamp in quality["updatedAt"].items():
        row = quality["qualities"].get(code, {})
        nav = finite(row.get("bubblePct"))
        if code in eligible and nav is not None:
            dated.append((code, datetime.fromisoformat(timestamp).astimezone(TZ), nav))
    if not dated:
        raise ValueError("gold cache has no NAV observations")
    day = max(ts.date() for _, ts, _ in dated)
    today = datetime.now(TZ).date()
    if not 0 <= (today - day).days <= 7:
        raise ValueError("gold cache date outside freshness window")
    navs = [nav for _, ts, nav in dated if ts.date() == day]
    ranked = []
    for code, ts, nav in dated:
        report = eligible[code]
        b, c = finite(report.get("goldBarAssetPct")), finite(report.get("goldCoinAssetPct"))
        if ts.date() == day and report.get("status") == "ok" and report.get("reportEndDate") and (b is not None or c is not None):
            intrinsic = ((b or 0) * bar + (c or 0) * coin) / 100
            ranked.append((nav + intrinsic, nav, intrinsic, report))
    ranked.sort(key=lambda row: row[0])
    if not ranked:
        raise ValueError("gold cache has no complete values")
    top, _, _, first = ranked[0]
    note = (f"ثبت آخرین دادهٔ مقایسه‌شده در رصد: <time datetime=\"{day}\">{localized(day)}</time> (میلادی). "
            f"کمترین حباب کل در {localized(len(ranked))} صندوق دارای دادهٔ کامل: "
            f"<strong>{text(first['symbol'])}، {percent(top)}</strong>. "
            f"حباب NAV در {localized(sum(v < 0 for v in navs))} از {localized(len(navs))} صندوق منفی است.")
    prices = underlying.get("imePrices", {})
    dates = "، ".join(f"{label}: {localized(prices.get(key, {}).get('source_date'))}"
                      for key, label in (("GoldBar", "شمش"), ("GoldCoin", "سکه")))
    provenance = (f'مبنای محاسبه: قیمت و NAV از <a href="https://www.tsetmc.com/" style="color:#67e8f9">تابلوی بازار</a>، '
                  f'وزن دارایی از کدال؛ تاریخ دادهٔ پایهٔ بورس کالا (میلادی): {dates}. '
                  '<a href="/blog/how-to-calculate-gold-fund-bubble/" style="color:#67e8f9">روش محاسبه</a>.')
    rows = [(https_link(r.get("sourceUrl"), r["symbol"], {"codal.ir", "www.codal.ir"}),
             percent(nav), percent(intrinsic), percent(total), localized(r["reportEndDate"]))
            for total, nav, intrinsic, r in ranked[:5]]
    return snapshot("خلاصه حباب صندوق‌های طلا", note, ["صندوق / کدال", "NAV", "ذاتی", "کل", "تاریخ پورتفو"], rows, provenance)


def two_x_snapshot(base):
    payload = get_json(base, "/api/leveraged-portfolios/latest")
    fund = next(row for row in payload["rows"] if str(row.get("fundId")) == "12433" and row.get("status") == "ok")
    date = fund["reportEndDate"]
    holdings = sorted((row for row in fund["holdings"] if finite(row.get("assetPct")) is not None),
                      key=lambda row: finite(row["assetPct"]), reverse=True)
    if not date or not holdings:
        raise ValueError("two-x report incomplete")
    previous = next((row for row in (payload.get("previousDistinctRows") or []) + (payload.get("previousRows") or [])
                     if str(row.get("fundId")) == "12433" and row.get("status") == "ok"
                     and row.get("reportEndDate") and row["reportEndDate"] < date and row.get("holdings")), None)
    prior = {row.get("symbol") or row.get("name"): finite(row.get("assetPct")) for row in (previous or {}).get("holdings", [])}
    rows = []
    for row in holdings[:5]:
        key = row.get("symbol") or row["name"]
        weight = finite(row["assetPct"])
        before = prior.get(key, 0) if previous else None
        delta = f"{weight - before:+.2f}".replace(".", "٫").translate(FA) if before is not None else "—"
        rows.append((text(key), text(row.get("name")), percent(weight), delta))
    note = f"سهامی اهرمی شاخصی کیان (دوایکس) · گزارش منتهی به <strong>{localized(date)}</strong> · وزن سهام: {percent(finite(fund.get('stockAssetPct')))}."
    if previous:
        note += f" تغییر وزن نسبت به گزارش {localized(previous['reportEndDate'])} است."
    official = https_link(fund.get("sourceUrl"), "صورت‌وضعیت رسمی کدال", {"codal.ir", "www.codal.ir"})
    return snapshot("اهم دارایی‌های پورتفوی دوایکس", note, ["نماد", "شرکت", "وزن", "تغییر (واحد درصد)"], rows, f"منبع: {official}.")


def bank_snapshot(funds, affiliations, today):
    ranked = []
    for row in funds:
        bank = affiliations.get(str(row.get("regNo")))
        monthly = finite(row.get("monthlyEfficiency"))
        raw = str(row.get("date") or row.get("_rasadDataDate") or "")[:10]
        if not bank or str(row.get("fundType")) != "4" or re.search(r"نیکوکاری|ارزی", row.get("name", "")) or monthly is None or monthly <= -100:
            continue
        try:
            date = datetime.fromisoformat(raw).date()
        except ValueError:
            continue
        if 0 <= (today - date).days <= 14:
            ranked.append((((1 + monthly / 100)**12 - 1) * 100, row, bank, date))
    ranked.sort(key=lambda v: v[0], reverse=True)
    if not ranked:
        raise ValueError("bank return source incomplete")
    rows = [(text(row.get("name")), https_link(bank.get("source"), bank.get("bank")),
             percent(finite(row["monthlyEfficiency"]) * 12 if finite(row.get("dividendIntervalPeriod")) == 1 else None),
             percent(compound), localized(date))
            for compound, row, bank, date in ranked[:5]]
    note = f"پنج ردیف اول از {localized(len(ranked))} صندوق دارای بازده معتبر. مرتب‌سازی بر اساس بازده مرکب سالانه‌شده از ماه اخیر؛ نرخ تضمین‌شده یا اعلامی نیست."
    return snapshot("بیشترین بازده مرکب صندوق‌های بانکی", note, ["صندوق", "بانک مرتبط", "ساده سالانه", "مرکب سالانه", "تاریخ داده (میلادی)"], rows,
                    'بازده ساده فقط برای صندوق‌های با پرداخت ماهانه برآورد می‌شود. منبع بازده: <a href="https://www.fipiran.com/" style="color:#67e8f9">اطلاعات صندوق‌ها</a>؛ عضویت گروه بانکی بر اساس پیوندهای مستند رصد.')


def replace_snapshot(page, content):
    if START in page or END in page:
        if page.count(START) != 1 or page.count(END) != 1 or page.index(START) > page.index(END):
            raise ValueError("unexpected snapshot markers")
        start = page.index(START)
        end = page.index(END, start) + len(END)
        return page[:start] + content + page[end:]
    boot = page.index("data-app-boot")
    stop = page.index("data-prerender-content", boot)
    area = page[boot:stop]
    heading_end = "</h1>" if "</h1>" in area else "</p>"
    insert = boot + area.index(heading_end) + len(heading_end)
    # Remove the generic loading copy only for the two uncustomized shells.
    tail = page[insert:]
    if heading_end == "</p>":
        tail = re.sub(r'^<p[^>]*>در حال دریافت آخرین داده‌ها…</p>', '', tail, count=1)
    return page[:insert] + "\n" + content + "\n" + tail


def refresh(base, root, affiliations):
    today = datetime.now(TZ).date()
    def funds():
        return get_json(base, "/api/funds/compare", date=today, source="stored")["items"]
    rows = None
    try:
        rows = funds()
    except Exception as exc:
        print(f"Funds unavailable: {exc}")
    routes = {
        "gold-fund-bubble": lambda: gold_snapshot(base, rows or []),
        "two-x-fund-portfolio": lambda: two_x_snapshot(base),
        "highest-bank-investment-fund-return": lambda: bank_snapshot(rows or [], affiliations, today),
    }
    failed = 0
    for route, render in routes.items():
        path = root / route / "index.html"
        try:
            old = path.read_text(encoding="utf-8")
            new = replace_snapshot(old, render())
            if old != new:
                with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
                    temporary = Path(file.name)
                    try:
                        file.write(new)
                        file.close()
                        temporary.chmod(path.stat().st_mode & 0o777)
                        os.replace(temporary, path)
                    finally:
                        temporary.unlink(missing_ok=True)
            print(f"{route}: {'updated' if old != new else 'unchanged'}")
        except Exception as exc:
            print(f"{route}: retained previous page ({exc})")
            failed += 1
    return failed


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1")
    parser.add_argument("--root", type=Path, default=Path("/var/www/html"))
    parser.add_argument("--bank-ids", type=Path, required=True)
    args = parser.parse_args()
    raise SystemExit(int(bool(refresh(args.base, args.root, json.loads(args.bank_ids.read_text(encoding="utf-8"))))))
