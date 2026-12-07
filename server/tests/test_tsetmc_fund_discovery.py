import sqlite3
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_master_store import ensure_schema  # noqa: E402
from tsetmc_fund_discovery import discover_market_funds, parse_market_funds  # noqa: E402


def market_row(ins_code, symbol, name, flow='1', group='51'):
    fields = [''] * 26
    fields[0], fields[2], fields[3] = ins_code, symbol, name
    fields[17], fields[18], fields[22], fields[25] = flow, '68', '305', group
    return ','.join(fields)


class TsetmcFundDiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        ensure_schema(self.db)

    def tearDown(self):
        self.db.close()

    def test_parser_keeps_funds_and_excludes_options(self):
        payload = '@@'.join([
            market_row('1', 'جدید', 'صندوق س جدید-ثابت'),
            market_row('2', 'ضجدید', 'اختیارخ جدید', flow='3', group='3A'),
        ])
        rows = parse_market_funds(payload)
        self.assertEqual([row['insCode'] for row in rows], ['1'])

    def test_new_fund_is_added_and_secondary_instrument_is_linked(self):
        records = [
            {'insCode': '10', 'symbol': 'آبی', 'name': 'صندوق درآمد ثابت آبی', 'flow': '2', 'group': '1A'},
            {'insCode': '11', 'symbol': 'آبی2', 'name': 'صندوق درآمد ثابت آبی', 'flow': '2', 'group': '2A'},
        ]
        result = discover_market_funds(self.db, records, '2026-09-28T12:00:00+00:00')
        self.assertEqual(result['newFunds'], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fund_master").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fund_source_identity WHERE source='tsetmc'").fetchone()[0], 2)
        instruments = self.db.execute('SELECT symbol FROM fund_market_instrument').fetchall()
        self.assertEqual({row['symbol'] for row in instruments}, {'آبی', 'آبی2'})

    def test_fourth_board_is_linked_to_primary_symbol(self):
        records = [
            {'insCode': '30', 'symbol': 'سبز', 'name': 'صندوق درآمد ثابت سبز', 'flow': '2', 'group': '1A'},
            {'insCode': '31', 'symbol': 'سبز4', 'name': 'صندوق درآمد ثابت سبز', 'flow': '2', 'group': '4A'},
        ]
        result = discover_market_funds(self.db, records, '2026-11-02T12:00:00+00:00')
        self.assertEqual(result['newFunds'], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fund_master").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fund_market_instrument").fetchone()[0], 2)

    def test_existing_fipiran_identity_is_linked_without_duplicate(self):
        now = '2026-09-28T12:00:00+00:00'
        self.db.execute('''
          INSERT INTO fund_master(
            fund_id, canonical_name, fund_type, trade_method, status, identity_source,
            locked_fields_json, first_seen, last_seen, created_at, updated_at
          ) VALUES('reg:1','در اوراق بهادار با درآمد ثابت رایا پایدار',4,
                   'Negotiable','active','fipiran','[]','2026-09-01','2026-09-28',?,?)
        ''', (now, now))
        records = [
            {'insCode': '20', 'symbol': 'پایدار', 'name': 'ص.س.درآمد ثابت رایا پایدار-د', 'flow': '2', 'group': '1A'},
            {'insCode': '21', 'symbol': 'پایدار2', 'name': 'ص.س.درآمد ثابت رایا پایدار-د', 'flow': '2', 'group': '2A'},
        ]
        result = discover_market_funds(self.db, records, now)
        self.assertEqual(result['newFunds'], 0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM fund_master").fetchone()[0], 1)
        linked = self.db.execute("SELECT COUNT(*) FROM fund_source_identity WHERE fund_id='reg:1'").fetchone()[0]
        self.assertEqual(linked, 2)

    def test_partial_market_watch_payload_is_rejected(self):
        self.db.execute('''
          INSERT INTO fund_master_settings(setting_key, setting_value, updated_at)
          VALUES('tsetmc_discovery_count','300','2026-09-27T00:00:00+00:00')
        ''')
        with self.assertRaisesRegex(RuntimeError, 'coverage dropped'):
            discover_market_funds(self.db, [], '2026-09-28T12:00:00+00:00')


if __name__ == '__main__':
    unittest.main()
