import json
import sqlite3
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fixed_income_rates import calculate_fixed_income_daily_rates  # noqa: E402


class FixedIncomeDailyRateTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
          CREATE TABLE fund_master(
            fund_id TEXT PRIMARY KEY, fund_type INTEGER, status TEXT,
            trade_method TEXT DEFAULT 'IssuanceAndCancellation', ins_code TEXT, symbol TEXT
          );
          CREATE TABLE fund_tsetmc_daily(
            fund_id TEXT, observation_date TEXT, market_price REAL,
            closing_price REAL, yesterday_price REAL, trade_count INTEGER
          );
          CREATE TABLE fund_source_identity(source TEXT, source_key TEXT, fund_id TEXT);
          CREATE TABLE fipiran_snapshots(snapshot_date TEXT, items_json TEXT);
        ''')

    def tearDown(self):
        self.db.close()

    def test_prefers_five_tsetmc_observations(self):
        self.db.execute("INSERT INTO fund_master(fund_id,fund_type,status,trade_method) VALUES('ins:1',4,'active','Negotiable')")
        for index, day in enumerate(('2026-08-26', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01'), 1):
            self.db.execute(
                'INSERT INTO fund_tsetmc_daily VALUES(?,?,?,?,?,?)',
                ('ins:1', day, 999, 100 + index, 100, 1),
            )
        result = calculate_fixed_income_daily_rates(self.db, '2026-09-02')
        rate = result['rates']['ins:1']
        self.assertEqual(rate['source'], 'tsetmc-market')
        self.assertEqual(rate['observationCount'], 5)
        self.assertAlmostEqual(rate['averageDailyRate'], 3.0)

    def test_falls_back_to_five_fipiran_workdays_and_skips_weekend(self):
        self.db.execute("INSERT INTO fund_master(fund_id,fund_type,status) VALUES('reg:2',4,'active')")
        self.db.execute("INSERT INTO fund_source_identity VALUES('fipiran','reg:2','reg:2')")
        rows = {
            '2026-08-26': 0.10,
            '2026-08-27': 99.0,
            '2026-08-28': 99.0,
            '2026-08-29': 0.11,
            '2026-08-30': 0.12,
            '2026-08-31': 0.13,
            '2026-09-01': 0.14,
        }
        for day, value in rows.items():
            item = {'regNo': '2', 'fundType': 4, 'date': day, 'cancelNav': 100, 'dailyEfficiency': value}
            self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?)', (day, json.dumps([item])))
        result = calculate_fixed_income_daily_rates(self.db, '2026-09-02')
        rate = result['rates']['reg:2']
        self.assertEqual(rate['source'], 'fipiran-daily-efficiency')
        self.assertEqual((rate['startDate'], rate['endDate']), ('2026-08-26', '2026-09-01'))
        self.assertAlmostEqual(rate['averageDailyRate'], 0.12)

    def test_missing_dated_observations_are_unavailable(self):
        self.db.execute("INSERT INTO fund_master(fund_id,fund_type,status) VALUES('reg:3',4,'active')")
        self.db.execute("INSERT INTO fund_source_identity VALUES('fipiran','reg:3','reg:3')")
        for day in ('2026-08-26', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01'):
            item = {'regNo': '3', 'fundType': 4, 'dailyEfficiency': 0}
            self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?)', (day, json.dumps([item])))
        result = calculate_fixed_income_daily_rates(self.db, '2026-09-02')
        self.assertNotIn('reg:3', result['rates'])


if __name__ == '__main__':
    unittest.main()
