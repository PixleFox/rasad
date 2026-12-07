import json
import sqlite3
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_flow_history import calculate_category_flow_history, _observations  # noqa: E402
from fund_daily_flow_store import ensure_schema as ensure_flow_schema  # noqa: E402
from fund_master_store import ensure_schema  # noqa: E402


class FundFlowHistoryTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        ensure_schema(self.db)
        ensure_flow_schema(self.db)
        self.db.execute('''CREATE TABLE fipiran_snapshots (
          snapshot_date TEXT PRIMARY KEY, items_json TEXT NOT NULL,
          item_count INTEGER NOT NULL, fetched_at TEXT NOT NULL
        )''')
        now = '2026-08-01T00:00:00+00:00'
        self.db.execute('''INSERT INTO fund_master(
          fund_id, canonical_name, fund_type, status, identity_source,
          locked_fields_json, first_seen, last_seen, created_at, updated_at
        ) VALUES('reg:1','ثابت',4,'active','fipiran','[]','2026-01-01','2026-08-01',?,?)''', (now, now))
        self.db.execute("INSERT INTO fund_source_identity VALUES('fipiran','reg:1','reg:1','2026-01-01','2026-08-01')")

    def tearDown(self):
        self.db.close()

    def add_snapshot(self, day, units, nav, source_date=None):
        item = {'regNo': '1', 'fundType': 4, 'investedUnits': units, 'cancelNav': nav, 'date': source_date}
        self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?,?,?)', (day, json.dumps([item]), 1, day))

    def test_flow_excludes_nav_change(self):
        self.add_snapshot('2026-08-01', 100_000_000, 10_000)
        self.add_snapshot('2026-08-02', 110_000_000, 12_000)
        result = calculate_category_flow_history(self.db, '2026-08-02', '2026-08-02')
        self.assertEqual(result['points'][0]['values']['fixedIncome'], 12)

    def test_unchanged_snapshot_is_not_shown_as_zero(self):
        self.add_snapshot('2026-08-01', 100, 10_000)
        self.add_snapshot('2026-08-02', 100, 12_000)
        result = calculate_category_flow_history(self.db, '2026-08-02', '2026-08-02')
        self.assertEqual(result['points'], [])

    def test_atash_and_noghrabi_shared_registration_keep_separate_units(self):
        items = [
            {'regNo':'12358','insCode':'56987424987755487','smallSymbolName':'آتش','typeOfInvest':'Negotiable','investedUnits':3509493979,'cancelNav':45557},
            {'regNo':'12358','insCode':'8620139816622134','smallSymbolName':'نقرابی','typeOfInvest':'Negotiable','investedUnits':8000000000,'cancelNav':11507},
        ]
        observed = _observations(items, {}, {})
        self.assertEqual(observed['ins:56987424987755487']['units'],3509493979)
        self.assertEqual(observed['ins:8620139816622134']['units'],8000000000)
        self.assertEqual(len(observed),2)

    def test_unverified_unit_split_not_added_to_category(self):
        self.add_snapshot('2026-08-01',100,10000,'2026-08-01')
        self.add_snapshot('2026-08-02',10000,100,'2026-08-02')
        result = calculate_category_flow_history(self.db,'2026-08-02','2026-08-02')
        self.assertEqual(result['points'],[])

    def test_chart_uses_real_source_date_not_snapshot_cache_key(self):
        self.add_snapshot('2026-08-26', 100_000_000, 10_000, '2026-08-31')
        self.add_snapshot('2026-08-27', 110_000_000, 10_000, '2026-09-01')
        result = calculate_category_flow_history(self.db, '2026-08-30', '2026-09-02')
        self.assertEqual(result['points'][0]['date'], '2026-09-01')

    def test_stored_day_overlays_without_erasing_snapshot_days(self):
        self.add_snapshot('2026-08-01', 100_000_000, 10_000, '2026-08-01')
        self.add_snapshot('2026-08-02', 110_000_000, 10_000, '2026-08-02')
        self.add_snapshot('2026-08-03', 120_000_000, 10_000, '2026-08-03')
        self.db.execute('''INSERT INTO fund_daily_flows(
          flow_date,fund_id,category_key,flow_rial,units_start,units_end,nav_end,
          previous_observation_date,source_date,status,calculated_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?)''', (
          '2026-08-03','reg:1','fixedIncome',200_000_000_000,110_000_000,
          120_000_000,10_000,'2026-08-02','2026-08-03','stored','2026-08-03',
        ))
        result = calculate_category_flow_history(self.db, '2026-08-02', '2026-08-03')
        self.assertEqual([point['date'] for point in result['points']], ['2026-08-02', '2026-08-03'])
        self.assertEqual(result['points'][0]['values']['fixedIncome'], 10)
        self.assertEqual(result['points'][1]['values']['fixedIncome'], 20)
        self.assertEqual(result['storage'], 'hybrid')


if __name__ == '__main__':
    unittest.main()
