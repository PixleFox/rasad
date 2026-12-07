import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_aum_benchmark import BENCHMARK_FUNDS, calculate_fund_aum_benchmark  # noqa: E402
from fund_master_store import ensure_schema  # noqa: E402


class FundAumBenchmarkTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / 'test.db')
        self.db = sqlite3.connect(self.path)
        self.db.row_factory = sqlite3.Row
        ensure_schema(self.db)
        self.db.execute('''CREATE TABLE fipiran_snapshots (
          snapshot_date TEXT PRIMARY KEY, items_json TEXT NOT NULL,
          item_count INTEGER NOT NULL, fetched_at TEXT NOT NULL
        )''')
        for fund_id, label in BENCHMARK_FUNDS:
            ins_code = fund_id.split(':', 1)[1]
            now = '2026-01-01T00:00:00+00:00'
            self.db.execute('''INSERT INTO fund_master(
              fund_id, canonical_name, manager, ins_code, initiation_date, status,
              identity_source, locked_fields_json, first_seen, last_seen, created_at, updated_at
            ) VALUES(?,?,?,?,'2020-01-01','active','tsetmc','[]','2020-01-01','2026-12-31',?,?)''',
              (fund_id, label, 'manager', ins_code, now, now))
            self.db.execute('INSERT INTO fund_source_identity VALUES(?,?,?,?,?)',
              ('tsetmc', f'ins:{ins_code}', fund_id, '2020-01-01', '2026-12-31'))

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def add_snapshot(self, requested, observed, multiplier=1):
        items = []
        for index, (fund_id, _label) in enumerate(BENCHMARK_FUNDS, 1):
            items.append({
                'insCode': fund_id.split(':', 1)[1],
                '_rasadDataDate': observed,
                'fundSize': multiplier * index * 10_000_000_000,
            })
        self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?,?,?)',
          (requested, json.dumps(items), len(items), requested))
        self.db.commit()

    def test_returns_real_aum_history_for_fixed_fund_set(self):
        self.add_snapshot('2025-01-01', '2025-01-01', 1)
        self.add_snapshot('2026-01-01', '2026-01-01', 2)
        result = calculate_fund_aum_benchmark(self.db, '2025-01-01', '2026-01-01')
        self.assertEqual(len(result['funds']), 10)
        self.assertEqual(result['funds'][0]['series'][0]['value'], 1)
        self.assertEqual(result['funds'][0]['series'][-1]['value'], 2)

    def test_rejects_nearest_snapshot_from_wrong_year(self):
        self.add_snapshot('2024-01-01', '2026-01-01', 1)
        result = calculate_fund_aum_benchmark(self.db, '2024-01-01', '2024-01-02')
        self.assertFalse(result['dates'])
        self.assertEqual(result['excludedSnapshots'][0]['reason'], 'source_date_mismatch')


if __name__ == '__main__':
    unittest.main()
