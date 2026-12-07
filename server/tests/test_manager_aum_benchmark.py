import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_master_store import ensure_schema  # noqa: E402
from manager_aum_benchmark import calculate_manager_aum_benchmark  # noqa: E402


class ManagerAumBenchmarkTests(unittest.TestCase):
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
        now = '2026-01-01T00:00:00+00:00'
        self.db.execute('''INSERT INTO fund_master(
          fund_id,canonical_name,manager,reg_no,status,identity_source,
          locked_fields_json,first_seen,last_seen,created_at,updated_at
        ) VALUES('reg:1','یک','سبدگردان آبان','1','active','fipiran','[]','2020-01-01','2026-12-31',?,?)''', (now, now))
        self.db.execute("INSERT INTO fund_source_identity VALUES('fipiran','reg:1','reg:1','2020-01-01','2026-12-31')")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_aggregates_each_fund_once_and_uses_billion_toman(self):
        items = [
            {'regNo': '1', 'manager': 'سبد گردان آبان', 'date': '2026-01-10', 'fundSize': 10_000_000_000_000},
            {'regNo': '1', 'manager': 'سبدگردان آبان', 'date': '2026-01-10', 'fundSize': 10_000_000_000_000},
        ]
        self.db.execute('INSERT INTO fipiran_snapshots VALUES(?,?,?,?)',
          ('2026-01-10', json.dumps(items), len(items), '2026-01-10'))
        self.db.commit()
        result = calculate_manager_aum_benchmark(self.db, '2026-01-01', '2026-01-31')
        aban = next(item for item in result['funds'] if item['id'] == 'آبان')
        self.assertEqual(aban['current']['value'], 1000)
        self.assertEqual(aban['current']['fundCount'], 1)


if __name__ == '__main__':
    unittest.main()
