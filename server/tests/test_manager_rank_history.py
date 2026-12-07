import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_master_store import ensure_schema  # noqa: E402
from manager_rank_history import calculate_manager_rank_history  # noqa: E402


class ManagerRankHistoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / 'test.db')
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        ensure_schema(db)
        db.execute('''CREATE TABLE fipiran_snapshots (
          snapshot_date TEXT PRIMARY KEY, items_json TEXT NOT NULL,
          item_count INTEGER NOT NULL, fetched_at TEXT NOT NULL
        )''')
        db.execute('''CREATE TABLE fund_daily_flows (
          flow_date TEXT NOT NULL, fund_id TEXT NOT NULL, category_key TEXT NOT NULL,
          flow_rial REAL, units_start REAL, units_end REAL NOT NULL, nav_end REAL NOT NULL,
          previous_observation_date TEXT, source_date TEXT, status TEXT NOT NULL,
          calculated_at TEXT NOT NULL, PRIMARY KEY(flow_date, fund_id)
        )''')
        self.db = db
        self.add_master('reg:1', 'مدیر ثابت', '2020-01-01')
        self.add_master('reg:2', 'مدیر جدید', '2026-02-01')

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def add_master(self, fund_id, manager, initiation):
        now = '2026-01-01T00:00:00+00:00'
        reg = fund_id.split(':', 1)[1]
        self.db.execute('''INSERT INTO fund_master(
          fund_id, canonical_name, manager, reg_no, initiation_date, status,
          identity_source, locked_fields_json, first_seen, last_seen, created_at, updated_at
        ) VALUES(?,?,?,?,?,'active','fipiran','[]','2020-01-01','2026-12-31',?,?)''',
          (fund_id, fund_id, manager, reg, initiation, now, now))
        self.db.execute('INSERT INTO fund_source_identity VALUES(?,?,?,?,?)',
          ('fipiran', f'reg:{reg}', fund_id, '2020-01-01', '2026-12-31'))

    def add_snapshot(self, requested, source_day, include_new=False):
        items = [{'regNo': '1', 'manager': 'نام اشتباه منبع', 'date': source_day, 'fundSize': 10_000_000_000_000}]
        if include_new:
            items.append({'regNo': '2', 'manager': 'نام اشتباه منبع', 'date': source_day, 'fundSize': 5_000_000_000_000})
        self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?,?,?)',
          (requested, json.dumps(items), len(items), requested))

    def test_uses_stable_manager_and_never_backfills_new_fund(self):
        self.add_snapshot('2026-01-10', '2026-01-10', include_new=True)
        self.add_snapshot('2026-02-10', '2026-02-10', include_new=True)
        self.db.commit()
        result = calculate_manager_rank_history(self.path, '2026-01-01', '2026-02-28')
        by_name = {manager['name']: manager for manager in result['managers']}
        self.assertIn('مدیر ثابت', by_name)
        self.assertNotIn('نام اشتباه منبع', by_name)
        self.assertEqual(by_name['مدیر جدید']['series']['aum'][0]['date'], '2026-02-10')

    def test_rejects_snapshot_whose_source_date_belongs_to_another_year(self):
        self.add_snapshot('2024-06-04', '2026-07-31')
        self.db.commit()
        result = calculate_manager_rank_history(self.path, '2024-06-01', '2024-06-10')
        self.assertEqual(result['metricDates']['aum'], [])
        self.assertEqual(result['excludedSnapshots'][0]['reason'], 'source_date_mismatch')

    def test_uses_source_manager_when_master_manager_is_missing(self):
        self.add_master('reg:3', '', '2020-01-01')
        items = [{'regNo': '3', 'manager': 'مشاور سرمایه گذاری معیار', 'date': '2026-01-10', 'fundSize': 5_000_000_000_000}]
        self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?,?,?)',
          ('2026-01-10', json.dumps(items), len(items), '2026-01-10'))
        self.db.commit()
        result = calculate_manager_rank_history(self.path, '2026-01-01', '2026-01-31')
        manager = next(item for item in result['managers'] if item['id'] == 'معیار')
        self.assertEqual(manager['series']['aum'][0]['value'], 0.5)

    def test_flow_uses_only_stored_daily_rows_and_requires_full_window(self):
        from datetime import date, timedelta
        start = date(2026, 1, 1)
        for offset in range(31):
            day = (start + timedelta(days=offset)).isoformat()
            self.db.execute('''INSERT INTO fund_daily_flows VALUES(
              ?, 'reg:1', 'fixedIncome', 10000000000, 1, 2, 1, ?, ?, 'stored', ?
            )''', (day, day, day, day))
        self.add_snapshot('2026-01-01', '2026-01-01')
        self.add_snapshot('2026-01-31', '2026-01-31')
        self.db.commit()
        result = calculate_manager_rank_history(self.path, '2026-01-01', '2026-01-31')
        manager = next(item for item in result['managers'] if item['name'] == 'مدیر ثابت')
        self.assertEqual(manager['series']['flow'][0]['date'], '2026-01-30')
        self.assertEqual(manager['series']['flow'][-1]['value'], 30)


if __name__ == '__main__':
    unittest.main()
