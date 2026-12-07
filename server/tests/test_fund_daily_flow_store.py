import sqlite3
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_daily_flow_store import store_snapshot_pair  # noqa: E402
from fund_master_store import ensure_schema  # noqa: E402


class DailyFlowStoreTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        ensure_schema(self.db)
        now = '2026-09-02T00:00:00+00:00'
        self.db.execute('''INSERT INTO fund_master(
          fund_id, canonical_name, fund_type, status, identity_source,
          locked_fields_json, first_seen, last_seen, created_at, updated_at
        ) VALUES('reg:1','ثابت',4,'active','fipiran','[]','2026-01-01','2026-09-02',?,?)''', (now, now))
        self.db.execute("INSERT INTO fund_source_identity VALUES('fipiran','reg:1','reg:1','2026-01-01','2026-09-02')")
        self.db.execute('''INSERT INTO fund_master(
          fund_id, canonical_name, fund_type, status, identity_source,
          locked_fields_json, first_seen, last_seen, created_at, updated_at
        ) VALUES('reg:2','بدون داده',6,'active','manual','[]','2026-01-01','2026-09-02',?,?)''', (now, now))

    def tearDown(self):
        self.db.close()

    def item(self, units, nav, day='2026-09-02'):
        return {'regNo': '1', 'fundType': 4, 'investedUnits': units, 'cancelNav': nav, 'date': day}

    def test_persists_per_fund_flow_without_nav_movement(self):
        result = store_snapshot_pair(
            self.db, '2026-09-02', [self.item(110_000_000, 12_000)],
            [self.item(100_000_000, 10_000, '2026-09-01')], '2026-09-01',
        )
        row = self.db.execute('SELECT * FROM fund_daily_flows').fetchone()
        self.assertEqual(result['changedFundCount'], 1)
        self.assertEqual(row['flow_rial'], 120_000_000_000)
        self.assertEqual(row['category_key'], 'fixedIncome')
        coverage = self.db.execute('SELECT status FROM fund_daily_flow_coverage ORDER BY fund_id').fetchall()
        self.assertEqual([row['status'] for row in coverage], ['stored', 'missing_source'])

    def test_unchanged_source_is_null_not_fake_zero(self):
        result = store_snapshot_pair(
            self.db, '2026-09-02', [self.item(100, 12_000)],
            [self.item(100, 10_000)], '2026-09-01',
        )
        row = self.db.execute('SELECT flow_rial, status FROM fund_daily_flows').fetchone()
        self.assertEqual(result['status'], 'unchanged_source')
        self.assertIsNone(row['flow_rial'])

    def test_unverified_split_is_not_money_inflow(self):
        store_snapshot_pair(self.db, '2026-09-02', [self.item(10000,100)],
                            [self.item(100,10000,'2026-09-01')], '2026-09-01')
        row = self.db.execute('SELECT flow_rial,status FROM fund_daily_flows').fetchone()
        self.assertIsNone(row['flow_rial'])
        self.assertEqual(row['status'], 'unit_action_unverified')

    def test_future_or_repeated_source_date_is_not_cash_flow(self):
        for day in ['2026-09-01','2026-09-03']:
            store_snapshot_pair(self.db, '2026-09-02', [self.item(200,10000,day)],
                                [self.item(100,10000,'2026-09-01')], '2026-09-01')
            row = self.db.execute('SELECT flow_rial,status FROM fund_daily_flows').fetchone()
            self.assertIsNone(row['flow_rial'])
            self.assertEqual(row['status'],'incomparable_source_dates')


if __name__ == '__main__':
    unittest.main()
