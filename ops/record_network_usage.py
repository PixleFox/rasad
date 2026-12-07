#!/usr/bin/env python3
"""Record new interface traffic; never infer pre-baseline provider usage."""
import argparse
import json
import pathlib
from datetime import datetime
from zoneinfo import ZoneInfo

parser = argparse.ArgumentParser()
parser.add_argument('--state', default='/var/lib/rasad/network-usage.json')
parser.add_argument('--interface', default='eth0')
args = parser.parse_args()
state_path = pathlib.Path(args.state)
try:
    state = json.loads(state_path.read_text())
except FileNotFoundError:
    state = {'days': {}}
stamp = datetime.now(ZoneInfo('Asia/Tehran')).isoformat()
day = stamp[:10]
boot = pathlib.Path('/proc/sys/kernel/random/boot_id').read_text().strip()
values = None
for line in pathlib.Path('/proc/net/dev').read_text().splitlines():
    name, sep, data = line.partition(':')
    if sep and name.strip() == args.interface:
        parts = data.split()
        values = [int(parts[0]), int(parts[8])]
        break
if values is None:
    raise SystemExit('Interface not found; retained previous counters')
previous = state.get('counter')
same_boot = state.get('boot') == boot
delta = [max(0, values[i] - previous[i]) for i in range(2)] if previous and same_boot else [0, 0]
daily = state['days'].setdefault(day, {'rx': 0, 'tx': 0})
daily['rx'] += delta[0]
daily['tx'] += delta[1]
state.update(counter=values, boot=boot, updatedAt=stamp)
state.setdefault('baselineAt', stamp)
state_path.parent.mkdir(parents=True, exist_ok=True)
temporary = state_path.with_suffix('.tmp')
temporary.write_text(json.dumps(state, separators=(',', ':')))
temporary.chmod(0o600)
temporary.replace(state_path)
print(json.dumps({'at': stamp, 'baselineAt': state['baselineAt'], 'day': daily,
                  'interval': {'rx': delta[0], 'tx': delta[1]},
                  'counterReset': bool(previous and not same_boot),
                  'scope': 'Observed since baseline; excludes unobserved intervals across reboots.'}))
