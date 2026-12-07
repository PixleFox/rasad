import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from leads_api import calculate_gold_implied_dollars, calculate_gold_underlying_bubbles, calculate_silver_underlying_bubble  # noqa: E402


class GoldBubbleTests(unittest.TestCase):
    def test_silver_bubble_uses_ime_rial_price_per_gram(self):
        prices = {'XAGUSD': {'price': 49.099}, 'USD': {'price': 273490}}
        ime = {'price_rial': 4_553_471}
        result = calculate_silver_underlying_bubble(prices, ime)
        fair = 49.099 * 273490 / 31.1034768
        self.assertAlmostEqual(result['fairSilver9999TomanPerGram'], fair * .9999)
        self.assertAlmostEqual(result['silverBarBubblePct'], (4_553_471 / 10 / (fair * .9999) - 1) * 100)

    def test_underlying_bubbles_use_world_gold_and_coin_pure_gold(self):
        prices = {
            'XAUUSD': {'price': 4050},
            'USD': {'price': 192880},
        }
        ime_prices = {
            'GoldBar': {'price_rial': 24_560_013, 'contract_size': 10},
            'GoldCoin': {'price_rial': 1_843_172_215, 'contract_size': 1},
        }
        result = calculate_gold_underlying_bubbles(prices, ime_prices)
        fair = 4050 * 192880 / 31.1034768
        self.assertAlmostEqual(result['fairGold24KTomanPerGram'], fair)
        self.assertAlmostEqual(result['goldBarBubblePct'], (24_560_013 / (fair * 0.995) - 1) * 100)
        self.assertAlmostEqual(result['goldCoinBubblePct'], (1_843_172_215 / (fair * 7.322382 * 10) - 1) * 100)

    def test_new_gold_coin_contract_uses_ime_contract_size(self):
        prices = {'XAUUSD': {'price': 3797}, 'USD': {'price': 294000}}
        ime_prices = {
            'GoldBar': {'price_rial': 34_312_080, 'contract_size': 10},
            'GoldCoin': {'price_rial': 2_612_950, 'contract_size': 1000},
        }
        result = calculate_gold_underlying_bubbles(prices, ime_prices)
        fair = 3797 * 294000 / 31.1034768
        self.assertAlmostEqual(result['goldCoinBubblePct'], (2_612_950 * 100 / (fair * 7.322382) - 1) * 100)

    def test_implied_dollar_uses_each_assets_pure_gold_content(self):
        prices = {
            'XAUUSD': {'price': 4407.48}, 'USD': {'price': 223000},
            'IR_GOLD_18K': {'price': 23_353_600},
            'IR_COIN_BAHAR': {'price': 229_225_000},
            'IR_COIN_EMAMI': {'price': 233_990_000},
            'IR_COIN_HALF': {'price': 119_000_000},
            'IR_COIN_QUARTER': {'price': 64_500_000},
            'IR_COIN_1G': {'price': 35_000_000},
        }
        result = calculate_gold_implied_dollars(prices)
        self.assertAlmostEqual(result['usd'], 223000)
        self.assertAlmostEqual(result['gold18K'], 23_353_600 * 31.1034768 / (4407.48 * .75))
        self.assertAlmostEqual(result['coinEmami'], 233_990_000 * 31.1034768 / (4407.48 * 7.322382))
        self.assertAlmostEqual(result['coin1G'], 35_000_000 * 31.1034768 / (4407.48 * .909))
