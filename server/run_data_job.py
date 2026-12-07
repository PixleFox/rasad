#!/usr/bin/env python3
"""Run one collector and persist its end-to-end operational outcome."""

import argparse
import json
import subprocess
import sys
import uuid

from data_pipeline import record_finish, record_start


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--job', required=True)
    parser.add_argument('--dataset', required=True)
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command:
        parser.error('collector command is required')
    run_id = str(uuid.uuid4())
    record_start(run_id, args.job, args.dataset)
    process = subprocess.run(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    output = (process.stdout or '')[-12000:]
    if output:
        sys.stdout.write(output)
    status = 'success' if process.returncode == 0 else 'failed'
    summary = {}
    for line in reversed(output.splitlines()):
        try:
            value = json.loads(line)
        except (TypeError, ValueError):
            continue
        if isinstance(value, dict):
            summary = value
            break
    effective_date = summary.get('date') or summary.get('periodEnd') or summary.get('snapshotDate')
    coverage_pct = None
    fund_count = summary.get('fundCount')
    observed_count = summary.get('observedFundCount')
    if isinstance(fund_count, (int, float)) and fund_count > 0 and isinstance(observed_count, (int, float)):
        coverage_pct = round(observed_count / fund_count * 100, 2)
    record_finish(
        run_id, args.job, args.dataset, status, process.returncode,
        {'outputTail': output[-4000:], 'summary': summary},
        effective_date=effective_date, coverage_pct=coverage_pct,
    )
    raise SystemExit(process.returncode)


if __name__ == '__main__':
    main()
