#!/usr/bin/env python3
"""Match Rasad holders to Codal issuers and collect dated board appointments."""
import argparse
from collections import defaultdict
from datetime import date, timedelta
import fcntl
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlencode, urljoin, urlsplit

from codal_gold_portfolio import CodalPortfolioError, _request_bytes, _request_json, normalize_text
from refresh_b2b_contacts import SOURCE, atomic_json
from update_gold_portfolios import gregorian_to_jalali


SEARCH = 'https://search.codal.ir/api/search/'
CODAL = 'https://codal.ir'
SUFFIX = re.compile(r'[-–،,.()\s]*(?:(?:سهامی|سهام)\s*(?:عام|خاص|خ|ع)|س\s*\.?\s*(?:خ|ع))[-–،,.()\s]*$')


def identity(name):
    text = normalize_text(name)
    text = SUFFIX.sub('', re.sub(r'^شرکت\s+', '', text))
    return ''.join(char for char in unicodedata.normalize('NFKC', text) if char.isalnum())


def market_issuers(holders, issuers, aliases=None):
    by_name = defaultdict(dict)
    for row in issuers:
        name, symbol = row['n'].strip(), row['sy'].strip()
        if name and symbol:
            by_name[identity(name)][identity(symbol)] = (name, symbol)
    matches = {}
    for key, holder in holders.items():
        name_key = identity(holder['name'])
        choices = by_name.get(name_key) or by_name.get((aliases or {}).get(name_key), {})
        if holder['kind'] == 'legal' and len(choices) == 1:
            name, symbol = next(iter(choices.values()))
            matches[key] = {'name': name, 'symbol': symbol, 'url': f'{CODAL}/ReportList.aspx?search&{urlencode({"Symbol": symbol})}'}
    return matches


class BoardTables(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.tables = defaultdict(list)
        self.table = None
        self.row = None
        self.cell = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        if tag == 'table':
            table_id = dict(attrs).get('id')
            if table_id in {'dgAssemblyBoardMember', 'Table3'}:
                self.table = table_id
        if self.table and tag == 'tr':
            self.row = []
        if self.row is not None and tag in {'td', 'th'}:
            self.cell = []

    def handle_endtag(self, tag):
        if self.cell is not None and tag in {'td', 'th'}:
            self.row.append(normalize_text(' '.join(self.cell)))
            self.cell = None
        if self.row is not None and tag == 'tr':
            self.tables[self.table].append(self.row)
            self.row = None
        if tag == 'table':
            self.table = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)


def people_from_board(html, link, published):
    tables = BoardTables(html).tables
    names = {}

    def add(name, role):
        if not re.fullmatch(r'[آ-یءۀ‌ -]{4,90}', name) or len(name.split()) < 2:
            return
        if re.search(r'^(شرکت|موسسه|صندوق|سازمان|بانک|فاقد|گروه|بنیاد|نام)\b', name):
            return
        key = identity(name)
        if key not in names:
            names[key] = {'name': name, 'role': role, 'url': link, 'source': 'اطلاعیه رسمی کدال', 'date': published}
        elif role not in names[key]['role']:
            names[key]['role'] += f' و {role}'

    for row in tables['dgAssemblyBoardMember']:
        if len(row) == 15 and 'مدیره' in row[6]:
            name = row[4] if row[4] and row[4] != 'فاقد نماینده' else row[1]
            add(name, row[6])
    if 'lblCeoTitle' in html:
        for row in tables['Table3']:
            if len(row) >= 4:
                add(row[0], 'مدیرعامل')
    return list(names.values())


def search_board(**filters):
    query = urlencode({'LetterType': 19, **filters})
    response = _request_json(f'{SEARCH}v2/q?{query}')
    if response.get('IsAttacker'):
        raise CodalPortfolioError('Codal rate limit')
    return response


def issuer_key(name, symbol):
    return identity(name), identity(symbol)


def board_report(report):
    path = urlsplit(report.get('Url', ''))
    if path.netloc or path.path.lower() != '/reports/decision.aspx':
        return None
    link = urljoin(CODAL, path.geturl())
    published = normalize_text(report.get('PublishDateTime'))
    return {'url': link, 'date': published.split(' ')[0], 'published': published,
            'trace': str(report.get('TracingNo') or link)}


def latest_board(issuer):
    response = search_board(Symbol=issuer['symbol'], PageNumber=1)
    for report in response.get('Letters', []):
        if issuer_key(report.get('CompanyName'), report.get('Symbol')) == issuer_key(issuer['name'], issuer['symbol']):
            if summary := board_report(report):
                return summary
    return None


def recent_board_feed(today, days, shard):
    def jalali(day):
        return '/'.join(str(part).zfill(2) for part in gregorian_to_jalali(day.year, day.month, day.day))

    end = today.replace(day=1) if shard else today
    first = (shard - 1) * 5 + 1 if shard else 1
    seen = set()
    for page in range(first, first + 5):
        result = search_board(PageNumber=page, FromDate=jalali(end - timedelta(days=days)), ToDate=jalali(end))
        for report in result.get('Letters', []):
            key = issuer_key(report.get('CompanyName'), report.get('Symbol'))
            if key not in seen and (summary := board_report(report)):
                seen.add(key)
                yield key, summary
        if page >= int(result.get('Page') or 1):
            break


def run(index, holdings, output, limit, refresh_catalog, recent_days, shard):
    today = date.today()
    old = json.loads(output.read_text()) if output.exists() else {'registry': {}, 'profiles': {}}
    if refresh_catalog or not old['registry']:
        companies = _request_json(SEARCH + 'v1/companies')
        if not isinstance(companies, list) or not companies:
            raise CodalPortfolioError('Invalid Codal issuer index')
        holders = json.loads(index.read_text())['holders']
        aliases = {identity(alias): identity(profile['name']) for profile in json.loads(SOURCE.read_text())['profiles'] for alias in profile['aliases']}
        registry = market_issuers(holders, companies, aliases)
    else:
        registry = old['registry']

    profiles = {}
    for key, issuer in registry.items():
        existing = old['profiles'].get(key, {})
        profiles[key] = {**(existing if existing.get('symbol') == issuer['symbol'] else {}), **issuer}
    assets = defaultdict(float)
    for row in json.loads(holdings.read_text()):
        if row[2] in profiles and isinstance(row[5], (int, float)):
            assets[row[2]] += row[5]
    # Keep the full issuer registry even if a report search fails partway through.
    def publish():
        atomic_json(output, {'registry': registry, 'profiles': profiles, 'updatedAt': today.isoformat()})

    publish()
    if recent_days:
        by_identity = defaultdict(list)
        for issuer in profiles.values():
            by_identity[issuer_key(issuer['name'], issuer['symbol'])].append(issuer)
        try:
            for key, report in recent_board_feed(today, recent_days, shard):
                for issuer in by_identity.get(key, []):
                    previous = issuer.get('latestReport') or issuer.get('report') or {}
                    if report['published'] > previous.get('published', previous.get('date', '')):
                        issuer['latestReport'] = report
        finally:
            publish()

    cutoff = (today - timedelta(days=24)).isoformat()
    def has_new_report(issuer):
        return issuer.get('latestReport') and issuer['latestReport']['trace'] != issuer.get('report', {}).get('trace')

    pending = [key for key, issuer in profiles.items() if has_new_report(issuer) or issuer.get('checkedAt', '') < cutoff]
    pending.sort(key=lambda key: (not has_new_report(profiles[key]), profiles[key].get('checkedAt', ''), -assets[key], key))
    checked = failed = 0
    for key in pending[:limit]:
        issuer = profiles[key]
        try:
            report = issuer.get('latestReport') if has_new_report(issuer) else latest_board(issuer)
            if report and issuer.get('report', {}).get('trace') != report['trace']:
                html, _ = _request_bytes(report['url'], attempts=1, timeout=15)
                issuer.update(latestReport=report, report=report, people=people_from_board(html.decode('utf-8', errors='replace'), report['url'], report['date']))
            issuer['checkedAt'] = today.isoformat()
            checked += 1
        except (CodalPortfolioError, ValueError, OSError) as error:
            failed += 1
            print(f'Codal source unavailable for {issuer["symbol"]}: {error}', flush=True)
            if any(marker in str(error) for marker in ('403', '429', 'rate limit', 'مدار محافظ', 'سقف ایمن')):
                break
        if (checked + failed) % 5 == 0:
            publish()
    publish()
    print(f'matched={len(profiles)} checked={checked} failed={failed} with_board={sum(bool(p.get("people")) for p in profiles.values())}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    root = Path('/var/www/html')
    parser.add_argument('--market', type=Path, default=root / 'fund-holders-data')
    parser.add_argument('--output', type=Path, default=root / 'b2b-data/issuers.json')
    parser.add_argument('--limit', type=int, default=8, choices=range(41), metavar='0-40')
    parser.add_argument('--refresh-catalog', action='store_true')
    parser.add_argument('--recent-days', type=int, default=0, choices=range(47), metavar='0-46')
    parser.add_argument('--feed-shard', type=int, default=0, choices=range(6))
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        run(args.market / 'index.json', args.market / 'market-holdings.json', args.output, args.limit, args.refresh_catalog, args.recent_days, args.feed_shard)


if __name__ == '__main__':
    main()
