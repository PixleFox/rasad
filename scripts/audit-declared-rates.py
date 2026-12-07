"""Collect candidates from the official sites in a Rasad compare response."""
import concurrent.futures
import html
import json
import re
import subprocess
import sys
from urllib.parse import urljoin, urlsplit

DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')
TAG = re.compile(r'<[^>]+>')
SIGNAL = re.compile(r'نرخ|سود|بازده')
PERCENT = re.compile(r'(?:\d{1,2}(?:[٫./،]\d{1,4})?\s*(?:[%٪]|درصد)|[%٪]\s*\d{1,2})')


def scan(fund):
    result = {'regNo': fund.get('regNo'), 'symbol': fund.get('smallSymbolName'),
              'name': fund.get('name'), 'sites': []}
    for website in fund.get('websiteAddress') or []:
        if not website.startswith(('https://', 'http://')):
            website = 'https://' + website
        if not urlsplit(website).hostname:
            continue
        for url in (website, website.replace('https://', 'http://', 1)):
            run = subprocess.run(['curl', '-fsSL', '--max-time', '10', '--max-filesize',
                                  '3000000', '-w', '\n%{url_effective}', url],
                                 capture_output=True, text=True, errors='replace')
            if run.returncode:
                continue
            raw, _, effective = run.stdout.rpartition('\n')
            clean = re.sub(r'<(script|style)\b[^>]*>.*?</\1>', ' ', raw, flags=re.I | re.S)
            clean = ' '.join(html.unescape(TAG.sub(' ', clean)).translate(DIGITS).split())
            hits = []
            for match in PERCENT.finditer(clean):
                excerpt = clean[max(0, match.start()-60):match.end()+55]
                if SIGNAL.search(excerpt) and excerpt not in hits:
                    hits.append(excerpt)
            raw = html.unescape(raw)
            links = sorted(set(re.findall(r'https?://(?:t\.me|telegram\.me|ble\.ir)/[\w/]+', raw)))
            image_paths = re.findall(
                r'<img\b[^>]*?\b(?:data-src|src)=["\']([^"\']+)', raw, re.I
            )
            image_paths.extend(re.findall(r"""url\(\s*["']?([^"'\s)]+)""", raw, re.I))
            images = list(dict.fromkeys(urljoin(effective, path) for path in image_paths
                if not path.startswith(('data:', '#')) and
                re.search(r'\.(?:jpe?g|png|webp)(?:[?#]|$)|ImageHandler\.ashx|/public/documents/', path, re.I)))
            result['sites'].append({'url': effective, 'title': clean[:110],
                                    'hits': hits[:16], 'telegram': links, 'images': images[:20]})
            break
    return result


if __name__ == '__main__':
    with open(sys.argv[1]) as stream:
        funds = [row for row in json.load(stream)['items'] if row.get('fundType') == 4]
    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
        for row in pool.map(scan, funds):
            print(json.dumps(row, ensure_ascii=False), flush=True)
