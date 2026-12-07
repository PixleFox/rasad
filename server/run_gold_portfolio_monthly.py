#!/usr/bin/env python3
"""Run the monthly Codal refresh on day 2 and retry incomplete funds on days 7 and 10."""

import argparse
import fcntl
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

from update_gold_portfolios import gregorian_to_jalali


RUNTIME_DIR = Path(os.getenv('RASAD_RUNTIME_DIR', '/opt/rasad'))
DATA_DIR = Path(os.getenv('RASAD_GOLD_DATA_DIR', '/var/lib/rasad/gold-portfolios'))
DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
PORTFOLIO_UPDATE_DAYS = frozenset({2, 7, 10})


def is_second_jalali_day(today=None):
    current = today or date.today()
    return gregorian_to_jalali(current.year, current.month, current.day)[2] == 2


def jalali_day(today=None):
    current = today or date.today()
    return gregorian_to_jalali(current.year, current.month, current.day)[2]


def is_portfolio_update_day(today=None):
    return jalali_day(today) in PORTFOLIO_UPDATE_DAYS


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--force', action='store_true', help='Run regardless of the Jalali day')
    parser.add_argument('--retry-incomplete', action='store_true', help='Only recheck funds without an exact report')
    args = parser.parse_args()
    day = jalali_day()
    if not args.force and not is_portfolio_update_day():
        print('skip: today is not Jalali day 2, 7, or 10')
        return

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    lock_path = DATA_DIR / 'monthly-update.lock'
    with lock_path.open('w') as lock_file:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        command = [
            sys.executable,
            str(RUNTIME_DIR / 'update_gold_portfolios.py'),
            '--funds', str(RUNTIME_DIR / 'gold_funds.json'),
            '--output-dir', str(DATA_DIR),
            '--raw-dir', str(DATA_DIR / 'raw'),
            '--db', DB_PATH,
        ]
        if args.retry_incomplete or (not args.force and day in {7, 10}):
            command.append('--retry-incomplete')
        child_env = os.environ.copy()
        child_env.setdefault('CODAL_REQUEST_MIN_INTERVAL', '5')
        child_env.setdefault('CODAL_REQUEST_JITTER', '1')
        child_env.setdefault('CODAL_REQUEST_LIMIT', '120')
        subprocess.run(command, check=True, env=child_env)


if __name__ == '__main__':
    main()
