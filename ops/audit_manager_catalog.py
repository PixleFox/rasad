#!/usr/bin/env python3
"""Inspect a downloaded compare response against Rasad's manager master list."""
import argparse
import json
import sys
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
from manager_catalog import VERSION, annotate_payload, resolve_manager

parser = argparse.ArgumentParser()
parser.add_argument('snapshot')
args = parser.parse_args()
source = json.loads(Path(args.snapshot).read_text())
result = annotate_payload(source)
assert len(source['items']) == len(result['items'])
groups, missing, unknown = defaultdict(list), [], set()
for before, after in zip(source['items'], result['items']):
    for field, value in before.items():
        if field not in ('manager', '_rasadManagerId', '_rasadManagerCatalogVersion'):
            assert after[field] == value, field
    manager = resolve_manager(before.get('_rasadRawManager', before.get('manager')))
    if manager['id']:
        groups[manager['id']].append(after)
    else:
        missing.append(before.get('regNo'))
    if manager['id'] and not manager['registered']:
        unknown.add(before.get('manager'))
original_aum = sum(Decimal(str(row.get('fundSize') or 0)) for row in source['items'])
result_aum = sum(Decimal(str(row.get('fundSize') or 0)) for row in result['items'])
assert original_aum == result_aum
print(json.dumps({'version': VERSION, 'funds': len(result['items']),
    'managers': len(groups), 'assignedFunds': sum(map(len, groups.values())),
    'unassignedFunds': len(missing), 'unregisteredNames': sorted(unknown),
    'aumUnchanged': original_aum == result_aum,
    'requestedGroups': {key: {'fundCount': len(groups[key]),
        'rawNames': sorted({row['_rasadRawManager'] for row in groups[key]})}
        for key in ('پاداشسرمایه', 'کوروش', 'ایساتیسپویاکیش')}}, ensure_ascii=False, indent=2))
