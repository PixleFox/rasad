import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from update_ime_gold_prices import selected_price  # noqa: E402


class ImeGoldPriceTests(unittest.TestCase):
    def test_prefers_last_trade_when_available(self):
        self.assertEqual(selected_price({'LastTradedPrice': 123, 'LastSettlementPrice': 100}), (123.0, 'last_trade'))

    def test_falls_back_to_settlement_when_market_is_closed(self):
        self.assertEqual(selected_price({'LastTradedPrice': 0, 'LastSettlementPrice': 100}), (100.0, 'settlement'))

    def test_rejects_missing_price(self):
        with self.assertRaises(ValueError):
            selected_price({'ContractCode': 'GoldBar', 'LastTradedPrice': 0, 'LastSettlementPrice': 0})
