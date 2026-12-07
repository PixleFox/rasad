import json
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from codal_gold_portfolio import (  # noqa: E402
    classify_asset,
    extract_excel_download_url,
    extract_report_end_date,
    extract_portfolio,
    normalize_text,
    report_search_window,
    search_reports,
    select_portfolio_report,
    select_nearest_portfolio_report,
    select_latest_published_portfolio_report,
)


SAMPLE_DIR = Path('/Users/alireza/Desktop/پورتفوی صندوق طلا')
EXPECTED = {
    '4.xlsx': (13_106_464, None),
    'gold portfolio 14050431.xlsx': (34_516_243, 65_712),
    'portfolio1405.04.31.xlsx': (3_901_698, 394),
    'زروان منتهی به 1405.04.31.xlsx': (4_228_217, 2_828),
    'صورت وضعیت پرتفوی- مثقال- تیرماه.xlsx': (14_704_530, 11_619),
    'پرتفوی تیرماه عیار (1).xlsx': (84_477_023, 160_271),
    'پرتفوی کهربا 1405.04.31.xlsx': (17_995_177, 43_024),
    'گزارش پرتفوی طلا نهایی منتهی به 1405.04.31.xlsx': (8_537_704, 9_561),
}

LIVE_FIXTURE_DIR = Path('var/gold-portfolios/raw/1405-04-31')


class TextAndCodalTests(unittest.TestCase):
    def test_normalize_text(self):
        self.assertEqual(normalize_text('گواهي\u200c ۱۴۰۵/۰۴/۳۱'), 'گواهی 1405/04/31')

    def test_asset_classifier_excludes_derivatives_and_silver(self):
        self.assertEqual(classify_asset('شمش طلا GoldBar'), 'gold_bar')
        self.assertEqual(classify_asset('گواهی سپرده تمام سکه بهار آزادی'), 'gold_coin')
        self.assertEqual(classify_asset('گواهی شمش نقره'), 'silver_bar')
        self.assertEqual(classify_asset('قرارداد اختیار خرید شمش طلا'), 'derivative')

    def test_search_window_covers_publication_month(self):
        self.assertEqual(report_search_window('1405/04/31'), ('1405/04/01', '1405/05/31'))
        self.assertEqual(report_search_window('1405/12/29'), ('1405/12/01', '1406/01/31'))

    def test_refresh_search_ignores_and_replaces_stale_cache(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            cache_dir = Path(temp_dir)
            with patch('codal_gold_portfolio._request_json', return_value={'Page': 1, 'Letters': [{'TracingNo': 1}]}) as request:
                self.assertEqual(search_reports('اهرم', '1405/05/31', cache_dir=cache_dir)[0]['TracingNo'], 1)
                request.return_value = {'Page': 1, 'Letters': [{'TracingNo': 2}]}
                self.assertEqual(search_reports('اهرم', '1405/05/31', cache_dir=cache_dir)[0]['TracingNo'], 1)
                self.assertEqual(search_reports('اهرم', '1405/05/31', cache_dir=cache_dir, refresh_cache=True)[0]['TracingNo'], 2)

    def test_selects_latest_exact_month_report(self):
        reports = [
            {'TracingNo': 1, 'Symbol': 'عیار', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۳/۳۱', 'AttachmentUrl': '/old'},
            {'TracingNo': 2, 'Symbol': 'عیار', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۴/۳۱', 'AttachmentUrl': '/first', 'PublishDateTime': '۱۴۰۵/۰۵/۰۲'},
            {'TracingNo': 3, 'Symbol': 'عیار', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۴/۳۱ (اصلاحیه)', 'AttachmentUrl': '/latest', 'PublishDateTime': '۱۴۰۵/۰۵/۰۳'},
        ]
        selected = select_portfolio_report(reports, '1405/04/31', 'عیار')
        self.assertEqual(selected['TracingNo'], 3)

    def test_selects_nearest_older_report_and_keeps_actual_date(self):
        reports = [
            {'TracingNo': 1, 'Symbol': 'زر', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۳/۱۴', 'AttachmentUrl': '/old'},
            {'TracingNo': 2, 'Symbol': 'زر', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۴/۱۴', 'AttachmentUrl': '/nearest'},
            {'TracingNo': 3, 'Symbol': 'زر', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری دوره ۱ ماهه منتهی به ۱۴۰۵/۰۵/۱۴', 'AttachmentUrl': '/future'},
        ]
        selected = select_nearest_portfolio_report(reports, '1405/04/31', 'زر')
        self.assertEqual(selected['TracingNo'], 2)
        self.assertEqual(extract_report_end_date(selected['Title']), '1405/04/14')

    def test_extracts_excel_attachment(self):
        page = '''<tr onclick="window.open(&#39;DownloadFile.aspx?id=abc%3d%3d&#39;);">
        <td><img src="../Images/xls.gif" /></td><td>صورت وضعیت پرتفوی</td></tr>'''
        self.assertEqual(
            extract_excel_download_url(page),
            'https://codal.ir/Reports/DownloadFile.aspx?id=abc%3d%3d',
        )

    def test_prefers_matching_attachment_when_report_has_multiple_subfunds(self):
        page = '''
        <tr onclick="window.open(&#39;DownloadFile.aspx?id=silver&#39;);"><td><img src="../Images/xls.gif" /></td><td>گزارش (نقران)</td></tr>
        <tr onclick="window.open(&#39;DownloadFile.aspx?id=gold&#39;);"><td><img src="../Images/xls.gif" /></td><td>گزارش (کهربا)</td></tr>
        '''
        self.assertEqual(
            extract_excel_download_url(page, preferred_label='کهربا'),
            'https://codal.ir/Reports/DownloadFile.aspx?id=gold',
        )

    def test_required_attachment_never_falls_back_to_another_subfund(self):
        page = '''
        <tr onclick="window.open(&#39;DownloadFile.aspx?id=silver&#39;);"><td><img src="../Images/xls.gif" /></td><td>نقره</td></tr>
        '''
        with self.assertRaisesRegex(Exception, 'جام طلا'):
            extract_excel_download_url(page, preferred_label='جام طلا', require_preferred=True)

    def test_opt_in_selection_handles_wrong_codal_title_year(self):
        reports = [
            {'TracingNo': 1, 'Symbol': 'سینرژی', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری منتهی به ۱۴۰۵/۰۳/۳۱', 'AttachmentUrl': '/old', 'PublishDateTime': '۱۴۰۵/۰۴/۰۶'},
            {'TracingNo': 2, 'Symbol': 'سینرژی', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری منتهی به ۱۴۰۴/۰۴/۳۱', 'AttachmentUrl': '/new', 'PublishDateTime': '۱۴۰۵/۰۵/۰۵'},
        ]
        selected = select_latest_published_portfolio_report(reports, expected_symbol='سینرژی')
        self.assertEqual(selected['TracingNo'], 2)

    def test_wrong_title_fallback_does_not_reuse_prior_month_publication(self):
        reports = [
            {'TracingNo': 1, 'Symbol': 'سینرژی', 'CompanyName': 'سبدگردان فارابی', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری منتهی به ۱۴۰۴/۰۵/۳۱', 'AttachmentUrl': '/old', 'PublishDateTime': '۱۴۰۵/۰۶/۰۳ ۱۲:۰۰:۰۰'},
            {'TracingNo': 2, 'Symbol': 'سینرژی', 'CompanyName': 'سبدگردان فارابی', 'Title': 'صورت وضعیت پورتفوی صندوق سرمایه گذاری منتهی به ۱۴۰۴/۰۶/۳۱', 'AttachmentUrl': '/new', 'PublishDateTime': '۱۴۰۵/۰۷/۰۴ ۱۲:۰۰:۰۰'},
        ]
        selected = select_latest_published_portfolio_report(
            reports,
            expected_symbol='سینرژی',
            company_contains='فارابی',
            published_not_before='1405/07/01',
        )
        self.assertEqual(selected['TracingNo'], 2)
        self.assertIsNone(select_latest_published_portfolio_report(
            reports[:1],
            expected_symbol='سینرژی',
            company_contains='فارابی',
            published_not_before='1405/07/01',
        ))


@unittest.skipUnless(SAMPLE_DIR.exists(), 'sample workbook directory is not available')
class SampleWorkbookTests(unittest.TestCase):
    def test_all_samples(self):
        for filename, (bar_count, coin_count) in EXPECTED.items():
            with self.subTest(filename=filename):
                result = extract_portfolio(SAMPLE_DIR / filename)
                self.assertEqual(result['status'], 'ok')
                self.assertEqual(result['goldBar']['count'], bar_count)
                self.assertEqual(result['goldCoin']['count'], coin_count)

    def test_missing_asset_is_not_silently_zeroed(self):
        result = extract_portfolio(SAMPLE_DIR / '4.xlsx')
        self.assertFalse(result['goldCoin']['rowFound'])
        self.assertIsNone(result['goldCoin']['count'])

    def test_asset_percentages_are_normalized_to_percent_units(self):
        fraction_file = SAMPLE_DIR / 'portfolio1405.04.31.xlsx'
        percent_file = SAMPLE_DIR / '4.xlsx'
        self.assertAlmostEqual(extract_portfolio(fraction_file)['goldBar']['assetPct'], 99.00526022852331)
        self.assertAlmostEqual(extract_portfolio(percent_file)['goldBar']['assetPct'], 99.99)

    def test_gold_row_can_appear_far_below_the_table_header(self):
        fixtures = list(LIVE_FIXTURE_DIR.glob('10778*.xlsx'))
        if not fixtures:
            self.skipTest('live Codal fixture is not available')
        result = extract_portfolio(fixtures[0])
        self.assertEqual(result['status'], 'ok')
        self.assertEqual(result['goldBar']['count'], 230_643)

    def test_small_percent_is_not_scaled_when_sheet_uses_percent_units(self):
        fixtures = list(LIVE_FIXTURE_DIR.glob('12458_زرگر_*.xlsx'))
        if not fixtures:
            self.skipTest('کارآمد live Codal fixture is not available')
        result = extract_portfolio(fixtures[0])
        self.assertEqual(result['status'], 'ok')
        self.assertAlmostEqual(result['goldBar']['assetPct'], 99.34079057618779)
        self.assertAlmostEqual(result['goldCoin']['assetPct'], 0.552715352824632)
        self.assertLessEqual(result['goldBar']['assetPct'] + result['goldCoin']['assetPct'], 100)

    def test_zar_ratio_header_is_supported(self):
        fixtures = list(LIVE_FIXTURE_DIR.glob('11530_زر_*.xlsx'))
        if not fixtures:
            self.skipTest('زر live Codal fixture is not available')
        result = extract_portfolio(fixtures[0])
        self.assertEqual(result['status'], 'ok')
        self.assertAlmostEqual(result['goldBar']['assetPct'], 82.52258840239573)
        self.assertAlmostEqual(result['goldCoin']['assetPct'], 17.47054612997591)

    def test_zarin_mellat_investment_percentage_header_is_supported(self):
        fixtures = list(LIVE_FIXTURE_DIR.glob('12531_*.xlsx'))
        if not fixtures:
            self.skipTest('طلای زرین ملت live Codal fixture is not available')
        result = extract_portfolio(fixtures[0])
        self.assertEqual(result['status'], 'ok')
        self.assertAlmostEqual(result['goldBar']['assetPct'], 99.47285493730756)

    def test_multi_sheet_current_holdings_are_merged(self):
        fixtures = list(LIVE_FIXTURE_DIR.glob('10771_گلدیس_*.xlsx'))
        if not fixtures:
            self.skipTest('گلدیس live Codal fixture is not available')
        result = extract_portfolio(fixtures[0])
        self.assertEqual(result['status'], 'ok')
        self.assertGreater(result['goldBar']['assetPct'], 80)
        self.assertGreater(result['goldCoin']['assetPct'], 5)


class RegistryTests(unittest.TestCase):
    def test_registry_has_39_distinct_rows(self):
        registry = json.loads((SERVER_DIR / 'gold_funds.json').read_text(encoding='utf-8'))
        self.assertEqual(len(registry), 39)
        identities = [(str(row['id']), row.get('symbol', ''), row['name']) for row in registry]
        self.assertEqual(len(identities), len(set(identities)))


if __name__ == '__main__':
    unittest.main()
