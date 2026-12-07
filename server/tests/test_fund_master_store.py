import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

import fund_master_store  # noqa: E402


class FundMasterContractTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db = sqlite3.connect(Path(self.temp_dir.name) / 'master.db')
        self.db.row_factory = sqlite3.Row
        self.db.execute('''CREATE TABLE fipiran_fund_registry (
          identity_key TEXT PRIMARY KEY, metadata_json TEXT NOT NULL,
          first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, updated_at TEXT NOT NULL
        )''')

    def tearDown(self):
        self.db.close()
        self.temp_dir.cleanup()

    def test_source_refresh_cannot_rename_or_delete_identity(self):
        original = {
            'regNo': '10', 'insCode': '100', 'name': 'صندوق پایدار',
            'smallSymbolName': 'پایدار', 'fundType': 21,
            'typeOfInvest': 'Negotiable',
        }
        fund_master_store.sync_items(self.db, [original], '2026-08-12', 'manual+tsetmc', True)
        changed = {**original, 'name': 'نام اشتباه منبع', 'fundType': 6}
        fund_master_store.sync_items(self.db, [changed], '2026-08-13', 'fipiran', False)
        catalog = fund_master_store.read_catalog(self.db)
        fund = catalog['ins:100']
        self.assertEqual(fund['name'], 'صندوق پایدار')
        self.assertEqual(fund['fundType'], 21)
        self.assertEqual(
            self.db.execute('SELECT COUNT(*) AS count FROM fund_identity_change_log').fetchone()['count'],
            2,
        )

    def test_missing_source_row_does_not_remove_existing_fund(self):
        item = {'regNo': '20', 'name': 'صندوق الف', 'typeOfInvest': 'IssuanceAndCancellation'}
        fund_master_store.sync_items(self.db, [item], '2026-08-12')
        fund_master_store.sync_items(self.db, [], '2026-08-13')
        names = {fund['name'] for fund in fund_master_store.read_catalog(self.db).values()}
        self.assertIn('صندوق الف', names)

    def test_legacy_migration_runs_even_when_daily_sync_prepopulated_master(self):
        legacy = {'regNo': 'old', 'name': 'صندوق قدیمی', 'typeOfInvest': 'IssuanceAndCancellation'}
        self.db.execute(
            'INSERT INTO fipiran_fund_registry VALUES(?,?,?,?,?)',
            ('reg:old', json.dumps(legacy), '2025-01-01', '2026-08-12', '2026-08-12T00:00:00+00:00'),
        )
        daily = {'regNo': 'new', 'name': 'صندوق جدید', 'typeOfInvest': 'IssuanceAndCancellation'}
        fund_master_store.sync_items(self.db, [daily], '2026-08-13')
        fund_master_store.bootstrap(self.db)
        names = {fund['name'] for fund in fund_master_store.read_catalog(self.db).values()}
        self.assertIn('صندوق قدیمی', names)
        self.assertIn('صندوق جدید', names)

    def test_identity_less_tradable_alias_is_preserved_but_not_exposed(self):
        alias = {
            'regNo': '30', 'name': 'نام حقوقی', 'fundType': 21,
            'typeOfInvest': 'Negotiable',
        }
        instrument = {
            **alias, 'name': 'صندوق واقعی', 'smallSymbolName': 'واقعی',
            'insCode': '300',
        }
        fund_master_store.sync_items(self.db, [alias, instrument], '2026-08-13')
        catalog = fund_master_store.read_catalog(self.db)
        self.assertIn('ins:300', catalog)
        self.assertNotIn('reg:30', catalog)
        status = self.db.execute("SELECT status FROM fund_master WHERE fund_id='reg:30'").fetchone()['status']
        self.assertEqual(status, 'alias')

    def test_identity_less_copy_is_hidden_even_when_source_marks_it_non_tradable(self):
        alias = {
            'regNo': '31', 'name': 'صندوق نمونه', 'fundType': 5,
            'typeOfInvest': 'IssuanceAndCancellation',
        }
        instrument = {
            **alias, 'smallSymbolName': 'نمونه', 'insCode': '310',
            'typeOfInvest': 'Negotiable',
        }
        fund_master_store.sync_items(self.db, [alias, instrument], '2026-10-01')
        catalog = fund_master_store.read_catalog(self.db)
        self.assertIn('ins:310', catalog)
        self.assertNotIn('reg:31', catalog)
        source = self.db.execute(
            "SELECT fund_id FROM fund_source_identity WHERE source='fipiran' AND source_key='reg:31'"
        ).fetchone()
        self.assertEqual(source['fund_id'], 'ins:310')

    def test_secondary_market_board_is_merged_into_base_fund(self):
        base = {
            'name': 'صندوق کالایی نمونه', 'smallSymbolName': 'نمونه',
            'insCode': '100', 'fundType': 5, 'typeOfInvest': 'Negotiable',
        }
        secondary = {
            'name': 'صندوق کالایی نمونه', 'smallSymbolName': 'نمونه2',
            'insCode': '200', 'fundType': 5, 'typeOfInvest': 'Negotiable',
        }
        fund_master_store.sync_items(self.db, [base, secondary], '2026-10-01')
        fund_master_store.ensure_schema(self.db)
        self.db.executemany('''
          INSERT INTO fund_market_instrument(
            source, source_key, fund_id, symbol, display_name, flow,
            market_group, first_seen, last_seen
          ) VALUES('tsetmc',?,?,?,?,?,?,?,?)
        ''', [
            ('100', 'ins:100', 'نمونه', 'صندوق کالایی نمونه', '7', 'QS', '2026-10-01', '2026-10-01'),
            ('200', 'ins:200', 'نمونه2', 'صندوق کالایی نمونه', '7', 'QT', '2026-10-01', '2026-10-01'),
        ])
        fund_master_store.bootstrap(self.db)
        catalog = fund_master_store.read_catalog(self.db)
        self.assertIn('ins:100', catalog)
        self.assertNotIn('ins:200', catalog)
        self.assertEqual(
            {item['symbol'] for item in catalog['ins:100']['_rasadMarketInstruments']},
            {'نمونه', 'نمونه2'},
        )
        linked = self.db.execute(
            "SELECT fund_id FROM fund_source_identity WHERE source='tsetmc' AND source_key='200'"
        ).fetchone()
        self.assertEqual(linked['fund_id'], 'ins:100')

    def test_fourth_market_board_is_merged_into_base_fund(self):
        base = {
            'name': 'صندوق درآمد ثابت نمونه', 'smallSymbolName': 'نمونه',
            'insCode': '300', 'fundType': 4, 'typeOfInvest': 'Negotiable',
        }
        secondary = {
            'name': 'صندوق درآمد ثابت نمونه', 'smallSymbolName': 'نمونه4',
            'insCode': '400', 'fundType': 4, 'typeOfInvest': 'Negotiable',
        }
        fund_master_store.sync_items(self.db, [base, secondary], '2026-11-02')
        fund_master_store.ensure_schema(self.db)
        self.db.executemany('''
          INSERT INTO fund_market_instrument(
            source, source_key, fund_id, symbol, display_name, flow,
            market_group, first_seen, last_seen
          ) VALUES('tsetmc',?,?,?,?,?,?,?,?)
        ''', [
            ('300', 'ins:300', 'نمونه', 'صندوق درآمد ثابت نمونه', '2', '1A', '2026-11-02', '2026-11-02'),
            ('400', 'ins:400', 'نمونه4', 'صندوق درآمد ثابت نمونه', '2', '4A', '2026-11-02', '2026-11-02'),
        ])
        fund_master_store.bootstrap(self.db)
        catalog = fund_master_store.read_catalog(self.db)
        self.assertIn('ins:300', catalog)
        self.assertNotIn('ins:400', catalog)
        self.assertEqual(
            {item['symbol'] for item in catalog['ins:300']['_rasadMarketInstruments']},
            {'نمونه', 'نمونه4'},
        )


if __name__ == '__main__':
    unittest.main()
