import sqlite3
import sys
import unittest
from datetime import date
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_master_store import ensure_schema  # noqa: E402
from new_fund_events import read_new_fund_events, sync_new_fund_events  # noqa: E402


class NewFundEventTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        ensure_schema(self.db)
        self.db.execute('''CREATE TABLE fund_tsetmc_daily (
          fund_id TEXT, observation_date TEXT, trade_count REAL, trade_volume REAL
        )''')

    def add_fund(self, fund_id, initiation, first_seen, fund_type=4):
        now = '2026-09-04T00:00:00+00:00'
        self.db.execute('''INSERT INTO fund_master(
          fund_id, canonical_name, fund_type, initiation_date, status,
          identity_source, locked_fields_json, first_seen, last_seen, created_at, updated_at
        ) VALUES(?,?,?,?, 'active','fipiran','[]',?,?,?,?)''',
        (fund_id, fund_id, fund_type, initiation, first_seen, first_seen, now, now))

    def test_only_recent_initiation_date_counts(self):
        self.add_fund('confirmed', '2026-08-20', '2026-09-01')
        self.add_fund('pending', '2020-01-01', '2026-09-02')
        sync_new_fund_events(self.db, date(2026, 9, 4))
        events = read_new_fund_events(self.db, 45, date(2026, 9, 4))
        by_id = {event['fundId']: event for event in events}
        self.assertEqual(by_id['confirmed']['status'], 'confirmed')
        self.assertEqual(by_id['confirmed']['basis'], 'official_initiation')
        self.assertNotIn('pending', by_id)

    def test_tsetmc_first_trade_does_not_define_newness(self):
        self.add_fund('etf', None, '2026-09-01')
        self.db.execute("INSERT INTO fund_tsetmc_daily VALUES('etf','2026-08-28',1,100)")
        sync_new_fund_events(self.db, date(2026, 9, 4))
        events = read_new_fund_events(self.db, 45, date(2026, 9, 4))
        self.assertEqual(events, [])


if __name__ == '__main__':
    unittest.main()
