import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from gold_portfolio_store import latest_payload, store_payload  # noqa: E402


class GoldPortfolioStoreTests(unittest.TestCase):
    def test_monthly_snapshot_replaces_stale_renamed_row(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / 'test.db'
            old = {
                'reportEndDate': '1405/04/31',
                'results': [{
                    'fundId': '11530', 'symbol': 'زر', 'fundName': 'نام قدیمی',
                    'requestedReportEndDate': '1405/04/31', 'status': 'ok',
                    'extracted': {'goldBar': {'assetPct': None}, 'goldCoin': {'assetPct': None}},
                }],
            }
            new = {
                'reportEndDate': '1405/04/31',
                'results': [{
                    'fundId': '11530', 'symbol': 'زر', 'fundName': 'امید ثروت ایرانیان',
                    'requestedReportEndDate': '1405/04/31', 'status': 'ok',
                    'extracted': {'goldBar': {'assetPct': 82.5}, 'goldCoin': {'assetPct': 17.4}},
                }],
            }
            store_payload(db_path, old)
            store_payload(db_path, new)
            with sqlite3.connect(db_path) as db:
                rows = db.execute(
                    'SELECT fund_name, gold_bar_asset_pct FROM gold_portfolio_snapshots'
                ).fetchall()
            self.assertEqual(rows, [('امید ثروت ایرانیان', 82.5)])

    def test_latest_payload_includes_previous_month(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / 'test.db'
            for report_date, bar_pct in [('1405/04/31', 80), ('1405/05/31', 85)]:
                store_payload(db_path, {
                    'reportEndDate': report_date,
                    'results': [{
                        'fundId': '1', 'symbol': 'طلا', 'fundName': 'صندوق طلا',
                        'requestedReportEndDate': report_date, 'reportEndDate': report_date,
                        'status': 'ok',
                        'extracted': {'goldBar': {'assetPct': bar_pct}, 'goldCoin': {'assetPct': 100 - bar_pct}},
                    }],
                })
            with sqlite3.connect(db_path) as db:
                db.row_factory = sqlite3.Row
                payload = latest_payload(db)
            self.assertEqual(payload['requestedReportEndDate'], '1405/05/31')
            self.assertEqual(payload['previousRequestedReportEndDate'], '1405/04/31')
            self.assertEqual(payload['previousRows'][0]['goldBarAssetPct'], 80)

    def test_latest_payload_keeps_last_valid_allocation_when_new_report_is_missing(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / 'test.db'
            store_payload(db_path, {
                'reportEndDate': '1405/04/31',
                'results': [{
                    'fundId': '10864', 'symbol': 'تابش', 'fundName': 'کالایی تابان تمدن',
                    'requestedReportEndDate': '1405/04/31', 'reportEndDate': '1405/04/23',
                    'status': 'ok',
                    'extracted': {'goldBar': {'assetPct': 99.8}, 'goldCoin': {'assetPct': 0}},
                }],
            })
            store_payload(db_path, {
                'reportEndDate': '1405/05/31',
                'results': [{
                    'fundId': '10864', 'symbol': 'تابش', 'fundName': 'کالایی تابان تمدن',
                    'requestedReportEndDate': '1405/05/31', 'reportEndDate': None,
                    'status': 'review',
                    'extracted': {'goldBar': {'assetPct': None}, 'goldCoin': {'assetPct': None}},
                }],
            })
            with sqlite3.connect(db_path) as db:
                db.row_factory = sqlite3.Row
                payload = latest_payload(db)
            row = payload['rows'][0]
            self.assertEqual(row['status'], 'ok')
            self.assertEqual(row['reportEndDate'], '1405/04/23')
            self.assertEqual(row['goldBarAssetPct'], 99.8)
            self.assertTrue(row['isHistoricalFallback'])


if __name__ == '__main__':
    unittest.main()
