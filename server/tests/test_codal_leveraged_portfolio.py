import json
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from codal_leveraged_portfolio import (  # noqa: E402
    extract_equity_portfolio,
    is_non_holding_label,
    load_cached_fund,
)


FIXTURE_DIR = Path('var/leveraged-portfolios/raw/1405-04-31')


class LeveragedHoldingLabelTests(unittest.TestCase):
    def test_page_carry_forward_rows_are_not_holdings(self):
        self.assertTrue(is_non_holding_label('نقل به صفحه بعد'))
        self.assertTrue(is_non_holding_label('نقل از صفحه قبل'))
        self.assertTrue(is_non_holding_label('  نقل   به   صفحه   بعد  '))

    def test_real_transport_company_is_still_a_holding(self):
        self.assertFalse(is_non_holding_label('توسعه حمل و نقل ریلی پارسیان'))

    def test_tavan_codal_company_filter_matches_published_name(self):
        funds = json.loads(Path('server/leveraged_funds.json').read_text(encoding='utf-8'))
        tavan = next(fund for fund in funds if fund['symbol'] == 'توان')
        self.assertIn(tavan['codalCompanyContains'], 'سهامی اهرمی توان مفید')


@unittest.skipUnless(FIXTURE_DIR.exists(), 'leveraged workbook fixtures are unavailable')
class LeveragedWorkbookTests(unittest.TestCase):
    def test_all_nine_funds_extract_valid_equity_holdings(self):
        files = sorted(FIXTURE_DIR.glob('*.xlsx'))
        self.assertEqual(len(files), 9)
        for path in files:
            with self.subTest(path=path.name):
                result = extract_equity_portfolio(path)
                self.assertEqual(result['status'], 'ok', result.get('statusDetail'))
                self.assertGreater(result['holdingCount'], 0)
                self.assertGreater(result['stockAssetPct'], 0)
                self.assertLessEqual(result['stockAssetPct'], 100.5)
                self.assertTrue(all(row['quantity'] > 0 for row in result['holdings']))
                self.assertTrue(all(0 <= row['assetPct'] <= 100.5 for row in result['holdings']))

    def test_derivatives_in_equity_sheet_are_excluded(self):
        path = next(FIXTURE_DIR.glob('11912_*.xlsx'))
        result = extract_equity_portfolio(path)
        self.assertGreater(result['excludedDerivativeCount'], 0)
        self.assertFalse(any('اختیار' in row['name'] for row in result['holdings']))

    def test_legacy_metadata_sidecar_preserves_codal_source(self):
        result = load_cached_fund(
            {'id': '11912', 'symbol': 'اهرم', 'name': 'سهامی اهرمی کاریزما'},
            '1405/04/31',
            FIXTURE_DIR,
        )
        self.assertIsNotNone(result)
        self.assertTrue(result.get('sourceUrl', '').startswith('https://codal.ir/'))


if __name__ == '__main__':
    unittest.main()
