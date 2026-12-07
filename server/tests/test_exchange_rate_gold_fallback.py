import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from update_exchange_rate import parse_tgju_gold_row  # noqa: E402


class TgjuGoldFallbackTests(unittest.TestCase):
    def test_converts_rial_gold_price_to_toman(self):
        item = parse_tgju_gold_row('IR_GOLD_18K', ['252,325,000', '', '', '', '', '', '2026/11/01', '1405/08/10'])
        self.assertEqual(item['price'], 25_232_500)
        self.assertEqual(item['unit'], 'تومان')
        self.assertEqual(item['date'], '1405/08/10')

    def test_keeps_ounce_in_dollars(self):
        item = parse_tgju_gold_row('XAUUSD', ['3,877.21', '', '', '', '', '', '2026/10/31', '1405/08/09'])
        self.assertEqual(item['price'], 3877.21)
        self.assertEqual(item['unit'], 'دلار')

    def test_uses_gregorian_date_when_tgju_omits_persian_date(self):
        item = parse_tgju_gold_row('IR_COIN_QUARTER', ['745,800,000', '', '', '', '', '', '2026/11/01', '2026-11-01'])
        self.assertEqual(item['date'], '2026/11/01')


if __name__ == '__main__':
    unittest.main()
