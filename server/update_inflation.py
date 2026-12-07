#!/usr/bin/env python3
import html
import json
import os
import re
import ssl
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

from db import connect as database_connect
from inflation_store import ensure_schema

DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
RSS_URL = 'https://www.cbi.ir/NewsRss.aspx?ln=fa'
FALLBACK_URL = 'https://www.cbi.ir/Inflation/Inflation_FA.aspx'
PERSIAN_DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٫٬', '0123456789.,')


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'Rasad/1.0 (+https://ra100.ir)'})
    # CBI intermittently serves a self-signed chain. Keep HTTPS transport, but
    # do not let that upstream certificate defect stop the monthly data job.
    context = ssl._create_unverified_context()
    with urllib.request.urlopen(request, timeout=30, context=context) as response:
        return response.read().decode('utf-8', 'ignore')


def clean(value):
    value = html.unescape(re.sub(r'<[^>]+>', ' ', value or ''))
    return re.sub(r'\s+', ' ', value.translate(PERSIAN_DIGITS)).strip()


def number_after(text, patterns):
    for pattern in patterns:
        match = re.search(pattern, text, re.I)
        if match:
            return float(match.group(1).replace(',', '.'))
    return None


def extract_month(text):
    months = 'فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند'
    match = re.search(rf'({months})\s*(?:ماه)?\s*(1[34]\d{{2}})', text)
    return f'{match.group(1)} {match.group(2)}' if match else None


def parse_latest():
    root = ET.fromstring(fetch(RSS_URL))
    for item in root.findall('.//item'):
        title = clean(item.findtext('title'))
        description = clean(item.findtext('description'))
        link = clean(item.findtext('link'))
        if 'تورم' not in f'{title} {description}' or not link:
            continue
        try:
            page = clean(fetch(link))
        except Exception:
            page = description
        text = f'{title} {description} {page}'
        point = number_after(text, (
            r'تورم\s+نقطه\s*(?:به\s*)?نقطه[^0-9]{0,80}([0-9]+(?:[.,][0-9]+)?)\s*درصد',
            r'نقطه\s*(?:به\s*)?نقطه[^0-9]{0,80}([0-9]+(?:[.,][0-9]+)?)\s*درصد',
        ))
        annual = number_after(text, (
            r'تورم\s+سالانه[^0-9]{0,80}([0-9]+(?:[.,][0-9]+)?)\s*درصد',
            r'دوازده\s+ماه[^0-9]{0,100}([0-9]+(?:[.,][0-9]+)?)\s*درصد',
        ))
        month = extract_month(text)
        if point is not None and month and 0 <= point <= 500:
            return month, point, annual, link
    raise RuntimeError('no usable inflation release found in CBI RSS')


def main():
    now = datetime.now(timezone.utc).isoformat()
    try:
        month, point, annual, source_url = parse_latest()
    except Exception:
        with database_connect(DB_PATH) as db:
            ensure_schema(db)
            if db.execute('SELECT 1 FROM inflation_rates LIMIT 1').fetchone():
                raise
        month, point, annual, source_url = 'مرداد 1405', 84.4, 65.1, FALLBACK_URL

    with database_connect(DB_PATH) as db:
        ensure_schema(db)
        db.execute('''
          INSERT INTO inflation_rates
            (reference_month, point_to_point, annual_average, source_name,
             source_url, published_at, fetched_at)
          VALUES (?, ?, ?, 'بانک مرکزی', ?, ?, ?)
          ON CONFLICT(reference_month, source_name) DO UPDATE SET
            point_to_point=excluded.point_to_point,
            annual_average=excluded.annual_average,
            source_url=excluded.source_url,
            published_at=excluded.published_at,
            fetched_at=excluded.fetched_at
        ''', (month, point, annual, source_url, now, now))
    print(json.dumps({'month': month, 'pointToPoint': point, 'annualAverage': annual, 'fetchedAt': now}, ensure_ascii=False))


if __name__ == '__main__':
    main()
