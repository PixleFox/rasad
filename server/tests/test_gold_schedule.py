import sys
import unittest
from datetime import date
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from run_gold_portfolio_monthly import is_portfolio_update_day, is_second_jalali_day  # noqa: E402
from update_gold_portfolios import needs_exact_retry  # noqa: E402


class GoldScheduleTests(unittest.TestCase):
    def test_runs_on_second_jalali_day(self):
        self.assertTrue(is_second_jalali_day(date(2026, 8, 24)))  # 1405/06/02

    def test_skips_other_days(self):
        self.assertFalse(is_second_jalali_day(date(2026, 8, 23)))

    def test_runs_on_second_seventh_and_tenth_jalali_day(self):
        self.assertTrue(is_portfolio_update_day(date(2026, 8, 24)))  # 1405/06/02
        self.assertTrue(is_portfolio_update_day(date(2026, 8, 29)))  # 1405/06/07
        self.assertTrue(is_portfolio_update_day(date(2026, 9, 1)))   # 1405/06/10
        self.assertFalse(is_portfolio_update_day(date(2026, 8, 30)))  # 1405/06/08

    def test_only_non_exact_snapshots_are_retried(self):
        self.assertTrue(needs_exact_retry(None, '1405/05/31'))
        self.assertTrue(needs_exact_retry({'reportEndDate': '1405/04/31', 'isDateFallback': True}, '1405/05/31'))
        self.assertFalse(needs_exact_retry({'reportEndDate': '1405/05/31', 'isDateFallback': False}, '1405/05/31'))
