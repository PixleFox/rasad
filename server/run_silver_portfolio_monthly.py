#!/usr/bin/env python3
"""Refresh silver-fund Codal portfolios on Jalali days 2, 7 and 10."""

import argparse
import fcntl
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

from update_gold_portfolios import gregorian_to_jalali


RUNTIME_DIR = Path(os.getenv('RASAD_RUNTIME_DIR', '/opt/rasad'))
DATA_DIR = Path(os.getenv('RASAD_SILVER_DATA_DIR', '/var/lib/rasad/silver-portfolios'))
DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
UPDATE_DAYS = frozenset({2, 7, 10})


def jalali_day(today=None):
    current = today or date.today()
    return gregorian_to_jalali(current.year, current.month, current.day)[2]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--retry-incomplete', action='store_true')
    args = parser.parse_args()
    day = jalali_day()
    if not args.force and day not in UPDATE_DAYS:
        print('skip: today is not Jalali day 2, 7, or 10')
        return
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with (DATA_DIR / 'monthly-update.lock').open('w') as lock_file:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        command = [
            sys.executable, str(RUNTIME_DIR / 'update_gold_portfolios.py'),
            '--funds', str(RUNTIME_DIR / 'silver_funds.json'),
            '--output-dir', str(DATA_DIR), '--raw-dir', str(DATA_DIR / 'raw'),
            '--db', DB_PATH, '--asset-kind', 'silver', '--output-prefix', 'silver-portfolios',
        ]
        if args.retry_incomplete or (not args.force and day in {7, 10}):
            command.append('--retry-incomplete')
        env = os.environ.copy()
        env.setdefault('CODAL_REQUEST_MIN_INTERVAL', '5')
        env.setdefault('CODAL_REQUEST_JITTER', '1')
        env.setdefault('CODAL_REQUEST_LIMIT', '60')
        subprocess.run(command, check=True, env=env)


if __name__ == '__main__':
    main()
