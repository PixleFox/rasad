#!/usr/bin/env python3
"""Refresh public business contact evidence from the reviewed source list."""
import argparse
import fcntl
import json
import os
import re
import tempfile
import unicodedata
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import URLError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser

SOURCE = Path(__file__).with_name('b2b_contact_sources.json')
USER_AGENT = 'RasadBusinessContacts/1.0 (+https://ra100.ir/)'
DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك', '01234567890123456789یک')


def compact(value):
    return ''.join(c for c in unicodedata.normalize('NFKC', value).translate(DIGITS).casefold() if c.isalnum() or c in '@._+')


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.links = set()
        self.hidden = None
        self.feed(raw)

    def handle_starttag(self, tag, attrs):
        if tag in {'script', 'style'}:
            self.hidden = tag
        if tag == 'a':
            href = dict(attrs).get('href') or ''
            if href.startswith(('tel:', 'mailto:')):
                self.links.add(unquote(href.split(':', 1)[1].split('?', 1)[0]).strip())

    def handle_endtag(self, tag):
        if tag == self.hidden:
            self.hidden = None

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def fetch(url, robots):
    site = urlsplit(url)
    origin = f'{site.scheme}://{site.netloc}'
    if origin not in robots:
        rules = RobotFileParser()
        try:
            with urlopen(Request(origin + '/robots.txt', headers={'User-Agent': USER_AGENT}), timeout=8) as response:
                rules.parse(response.read(256_000).decode('utf-8', errors='replace').splitlines())
        except URLError as error:
            if getattr(error, 'code', None) not in {404, 410}:
                raise
            rules.parse([])
        robots[origin] = rules
    if not robots[origin].can_fetch(USER_AGENT, url):
        raise ValueError('source disallows automated access')
    with urlopen(Request(url, headers={'User-Agent': USER_AGENT, 'Accept': 'text/html'}), timeout=12) as response:
        if urlsplit(url).hostname.removeprefix('www.') != urlsplit(response.url).hostname.removeprefix('www.'):
            raise ValueError('redirect changed the source domain')
        if response.headers.get_content_type() not in {'text/html', 'application/xhtml+xml'}:
            raise ValueError('source is not an HTML page')
        raw = response.read(2_500_001)
        if len(raw) > 2_500_000:
            raise ValueError('page exceeds size limit')
        return Page(raw.decode(response.headers.get_content_charset() or 'utf-8', errors='replace'))


def inspect(record, page):
    lines = page.parts
    anchor = compact(record.get('name') or record['anchor'])
    if record.get('name'):
        indexes = [index for index, value in enumerate(lines) if anchor in compact(value)]
        return any(all(compact(record[key]) in compact(' '.join(lines[max(0, index - 2):index + 14]))
                       for key in ('phone', 'email') if record.get(key)) for index in indexes)
    text = compact(' '.join(lines) + ' ' + ' '.join(page.links))
    phone = re.sub(r'\D', '', record.get('phone', ''))
    phone_ok = not phone or phone in text or phone[3:] + phone[:3] in text
    return anchor in text and phone_ok and (not record.get('email') or compact(record['email']) in text)


def atomic_json(path, data, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=f'.{path.name}.')
    try:
        with os.fdopen(fd, 'w') as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
            os.fchmod(handle.fileno(), mode)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def refresh(source, output, review, day):
    data = json.loads(source.read_text())
    previous = json.loads(output.read_text()) if output.exists() else {'profiles': []}
    status = {}
    for profile in previous['profiles']:
        for section in ('people', 'contacts'):
            for record in profile[section]:
                status[(profile['name'], section, record['label'], record['url'])] = record
    checks = {}
    for profile in data['profiles']:
        for section in ('people', 'contacts'):
            for record in profile[section]:
                url = record['url']
                if record.pop('refresh', False):
                    checks.setdefault(url, []).append(record)
                    old = status.get((profile['name'], section, record['label'], url), {})
                    for key in ('checkedAt', 'lastAttemptAt', 'status'):
                        if key in old and all(record.get(field) == old.get(field) for field in ('name', 'phone', 'email', 'address', 'role')):
                            record[key] = old[key]
                else:
                    record.pop('anchor', None)

    report = {'date': date.today().isoformat(), 'sources': []}
    previous_review = json.loads(review.read_text()) if review.exists() else {'sources': []}
    reports_by_url = {entry['url']: entry for entry in previous_review['sources'] if entry['url'] in checks}
    robots = {}
    for index, (url, records) in enumerate(sorted(checks.items())):
        if day != 0 and index % 5 + 1 != day:
            continue
        try:
            page = fetch(url, robots)
            changed = []
            for record in records:
                record['lastAttemptAt'] = report['date']
                if inspect(record, page):
                    record.update(checkedAt=report['date'], status='verified')
                else:
                    record['status'] = 'review'
                    changed.append(record.get('name') or record['label'])
            entry = {'url': url, 'checkedOn': report['date'], 'records': len(records), 'needsReview': changed}
            if changed:
                entry['candidateBusinessLinks'] = sorted(page.links)[:50]
            report['sources'].append(entry)
        except (OSError, URLError, ValueError, LookupError) as error:
            for record in records:
                record.update(lastAttemptAt=report['date'], status='unavailable')
            report['sources'].append({'url': url, 'checkedOn': report['date'], 'error': str(error)[:240]})

    for records in checks.values():
        for record in records:
            record.pop('anchor', None)
    atomic_json(output, data)
    reports_by_url.update((entry['url'], entry) for entry in report['sources'])
    atomic_json(review, {**report, 'sources': list(reports_by_url.values())}, 0o600)
    print(f'profiles={len(data["profiles"])} sources_checked={len(report["sources"])} '
          f'needs_review={sum(bool(r.get("needsReview")) or "error" in r for r in report["sources"])}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--output', type=Path, default=Path('/var/www/html/b2b-data/contacts.json'))
    parser.add_argument('--review', type=Path, default=Path('/var/lib/rasad/b2b/contact-review.json'))
    parser.add_argument('--shard', type=int, choices=range(6), default=0, help='0 checks every configured URL, 1–5 selects one shard')
    args = parser.parse_args()
    args.review.parent.mkdir(parents=True, exist_ok=True)
    with args.review.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        refresh(args.source, args.output, args.review, args.shard)


if __name__ == '__main__':
    main()
