#!/usr/bin/env python3
"""Summarize nginx combined logs without exposing visitor addresses."""
import argparse
import collections
import gzip
import json
import re
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument('logs', nargs='+')
args = parser.parse_args()
pattern = re.compile(r'^\S+ \S+ \S+ \[([^]]+)\] "\S+ (\S+) [^"]+" (\d{3}) (\d+|-)')
routes = collections.defaultdict(lambda: [0, 0])
days = collections.Counter()
matched = skipped = 0
for path in args.logs:
    opener = gzip.open if path.endswith('.gz') else open
    with opener(path, 'rt', errors='replace') as stream:
        for line in stream:
            match = pattern.match(line)
            if not match:
                skipped += 1
                continue
            day, uri, status, size = match.groups()
            size = int(size) if size != '-' else 0
            # No IPs, auth names, query strings or private payloads in report.
            route = urlsplit(uri).path
            routes[route][0] += 1
            routes[route][1] += size
            days[day.split(':')[0]] += size
            matched += 1
print(json.dumps({
    'requests': matched, 'unparsedLines': skipped,
    'responseBodyBytes': sum(days.values()), 'dailyResponseBodyBytes': dict(days),
    'largestRoutes': [dict(path=route, requests=values[0], bytes=values[1])
                      for route, values in sorted(routes.items(), key=lambda row: -row[1][1])[:30]],
    'scope': 'Nginx body bytes only; excludes ingestion, SSH, headers and network overhead.',
}, ensure_ascii=False, indent=2))
