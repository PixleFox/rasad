import sys
import unittest
from datetime import date
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from run_leveraged_portfolio_monthly import is_portfolio_update_day  # noqa: E402


class LeveragedScheduleTests(unittest.TestCase):
    def test_runs_on_jalali_days_two_seven_and_ten(self):
        self.assertTrue(is_portfolio_update_day(date(2026, 8, 24)))  # 1405/06/02
        self.assertTrue(is_portfolio_update_day(date(2026, 8, 29)))  # 1405/06/07
        self.assertTrue(is_portfolio_update_day(date(2026, 9, 1)))   # 1405/06/10

    def test_skips_other_jalali_days(self):
        self.assertFalse(is_portfolio_update_day(date(2026, 8, 25)))  # 1405/06/03
        self.assertFalse(is_portfolio_update_day(date(2026, 8, 30)))  # 1405/06/08


if __name__ == '__main__':
    unittest.main()
