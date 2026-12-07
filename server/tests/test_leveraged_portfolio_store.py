import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from leveraged_portfolio_store import latest_payload, store_payload  # noqa: E402


class LeveragedPortfolioStoreTests(unittest.TestCase):
    def test_latest_payload_includes_previous_holdings(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / 'test.db'
            for report_date, pct, quantity in [('1405/04/31', 4.5, 100), ('1405/05/31', 6.0, 140)]:
                store_payload(db_path, {
                    'reportEndDate': report_date,
                    'results': [{
                        'fundId': '1', 'symbol': 'اهرم', 'fundName': 'صندوق اهرمی',
                        'requestedReportEndDate': report_date, 'reportEndDate': report_date,
                        'status': 'ok', 'extracted': {
                            'holdingCount': 1, 'stockAssetPct': pct,
                            'holdings': [{'name': 'شرکت نمونه', 'symbol': 'نمونه', 'quantity': quantity, 'assetPct': pct}],
                        },
                    }],
                })
            with sqlite3.connect(db_path) as db:
                db.row_factory = sqlite3.Row
                payload = latest_payload(db)
            self.assertEqual(payload['previousRequestedReportEndDate'], '1405/04/31')
            self.assertEqual(payload['previousRows'][0]['holdings'][0]['quantity'], 100)
            self.assertEqual(payload['previousDistinctRows'][0]['holdings'][0]['quantity'], 100)
            self.assertEqual(payload['rows'][0]['holdings'][0]['assetPct'], 6.0)

    def test_fallback_snapshot_compares_with_previous_distinct_report(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = Path(temp_dir) / 'test.db'
            cases = [
                ('1405/04/31', '1405/04/31', 100),
                ('1405/05/31', '1405/05/31', 140),
                ('1405/06/31', '1405/05/31', 140),
            ]
            for requested_date, report_date, quantity in cases:
                store_payload(db_path, {
                    'reportEndDate': requested_date,
                    'results': [{
                        'fundId': '1', 'symbol': 'بیدار', 'fundName': 'صندوق اهرمی بیدار',
                        'requestedReportEndDate': requested_date, 'reportEndDate': report_date,
                        'isDateFallback': requested_date != report_date,
                        'status': 'ok', 'extracted': {
                            'holdingCount': 1, 'stockAssetPct': 5,
                            'holdings': [{'name': 'شرکت نمونه', 'quantity': quantity, 'assetPct': 5}],
                        },
                    }],
                })
            with sqlite3.connect(db_path) as db:
                db.row_factory = sqlite3.Row
                payload = latest_payload(db)
            self.assertEqual(payload['rows'][0]['reportEndDate'], '1405/05/31')
            self.assertEqual(payload['previousRows'][0]['reportEndDate'], '1405/05/31')
            self.assertEqual(payload['previousDistinctRows'][0]['reportEndDate'], '1405/04/31')
            self.assertEqual(payload['previousDistinctRows'][0]['holdings'][0]['quantity'], 100)


if __name__ == '__main__':
    unittest.main()
