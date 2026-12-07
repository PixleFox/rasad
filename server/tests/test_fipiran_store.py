import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fipiran_store import (  # noqa: E402
    apply_field_fallbacks,
    clamp_first_seen,
    default_compare_dates,
    drop_incomplete_tradable_aliases,
    observation_day,
    read_compare_cache,
    upsert_registry_items,
    remember_field_fallback,
    write_compare_cache,
)
import fipiran_store  # noqa: E402


class IdentityContractTests(unittest.TestCase):
    def test_incomplete_tradable_alias_is_removed_when_complete_identity_exists(self):
        items = [
            {'regNo': '11859', 'name': 'ثابت مانی', 'typeOfInvest': 'Negotiable'},
            {'regNo': '11859', 'name': 'ثابت مانی', 'smallSymbolName': 'مانی', 'insCode': '61265100181977543', 'typeOfInvest': 'Negotiable'},
        ]
        kept = drop_incomplete_tradable_aliases(items)
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]['insCode'], '61265100181977543')

    def test_distinct_complete_symbols_are_preserved(self):
        items = [
            {'regNo': '1', 'smallSymbolName': 'الف', 'insCode': '11', 'typeOfInvest': 'Negotiable'},
            {'regNo': '1', 'smallSymbolName': 'ب', 'insCode': '22', 'typeOfInvest': 'Negotiable'},
        ]
        self.assertEqual(drop_incomplete_tradable_aliases(items), items)

    def test_legitimate_issuance_fund_is_never_removed(self):
        items = [
            {'regNo': '1', 'name': 'صدور ابطالی', 'typeOfInvest': 'IssuanceAndCancellation'},
            {'regNo': '1', 'smallSymbolName': 'الف', 'insCode': '11', 'typeOfInvest': 'Negotiable'},
        ]
        self.assertEqual(drop_incomplete_tradable_aliases(items), items)


class SeenDateContractTests(unittest.TestCase):
    def test_observation_uses_fetch_time_not_requested_snapshot_date(self):
        self.assertEqual(observation_day('2026-08-10T21:00:00+00:00'), '2026-08-11')

    def test_first_seen_cannot_predate_initiation(self):
        metadata = {'initiationDate': '2026-07-11T00:00:00'}
        self.assertEqual(clamp_first_seen('2024-06-04', metadata), '2026-07-11')

    def test_registry_upsert_uses_observation_day(self):
        db = sqlite3.connect(':memory:')
        db.row_factory = sqlite3.Row
        db.execute('''CREATE TABLE fipiran_fund_registry (
            identity_key TEXT PRIMARY KEY, metadata_json TEXT NOT NULL,
            first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, updated_at TEXT NOT NULL
        )''')
        item = {'regNo': '1', 'name': 'صندوق', 'typeOfInvest': 'IssuanceAndCancellation', 'initiationDate': '2020-01-01'}
        upsert_registry_items(db, '2019-01-01', [item], '2026-08-10T21:00:00+00:00')
        row = db.execute('SELECT first_seen, last_seen FROM fipiran_fund_registry').fetchone()
        self.assertEqual((row['first_seen'], row['last_seen']), ('2026-08-11', '2026-08-11'))


class CompareCacheContractTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.previous_db_path = fipiran_store.DB_PATH
        self.previous_schema_ready = fipiran_store.SCHEMA_READY
        fipiran_store.SCHEMA_READY = False
        fipiran_store.DB_PATH = str(Path(self.temp_dir.name) / 'cache.db')

    def tearDown(self):
        fipiran_store.DB_PATH = self.previous_db_path
        fipiran_store.SCHEMA_READY = self.previous_schema_ready
        self.temp_dir.cleanup()

    def test_atash_future_source_row_never_becomes_historical_baseline(self):
        master = {'regNo':'12358','insCode':'56987424987755487','smallSymbolName':'آتش', 'name':'آتش', 'typeOfInvest':'Negotiable'}
        future = dict(master, investedUnits=200, cancelNav=12000, date='2026-10-11')
        previous = dict(master, investedUnits=100, cancelNav=10000, date='2026-10-05')
        snapshots = {
            '2026-10-06': dict(date='2026-10-06',items=[future],fetchedAt='2026-10-11'),
            '2026-10-05': dict(date='2026-10-05',items=[previous],fetchedAt='2026-10-05'),
        }
        with patch.object(fipiran_store,'read_snapshots',side_effect=lambda days:{d:snapshots[d] for d in days if d in snapshots}), \
             patch.object(fipiran_store,'read_registry_for',return_value={'ins:56987424987755487':master}), \
             patch.object(fipiran_store,'fund_master_identity_map',return_value={}), \
             patch.object(fipiran_store,'tsetmc_observations_for_date',return_value=({},{})):
            result = fipiran_store.compare_snapshot('2026-10-06',local_only=True)
        fund = result['items'][0]
        self.assertEqual(fund['investedUnits'],100)
        self.assertEqual(fund['_rasadUnitsDate'],'2026-10-05')

    def test_materialized_payload_round_trips_and_tracks_snapshot_revision(self):
        with fipiran_store.connect() as db:
            db.execute(
                'INSERT INTO fipiran_snapshots(snapshot_date, items_json, item_count, fetched_at) VALUES(?,?,?,?)',
                ('2026-08-13', '[]', 0, '2026-08-13T08:00:00+00:00'),
            )
        payload = {'requestedDate': '2026-08-13', 'date': '2026-08-13', 'items': [{'regNo': '1'}]}
        compact = write_compare_cache('2026-08-13', payload)
        cached = read_compare_cache('2026-08-13')
        self.assertTrue(cached['fresh'])
        self.assertEqual(cached['payloadJson'], compact)

        with fipiran_store.connect() as db:
            db.execute(
                'UPDATE fipiran_snapshots SET fetched_at=? WHERE snapshot_date=?',
                ('2026-08-13T09:00:00+00:00', '2026-08-13'),
            )
        self.assertFalse(read_compare_cache('2026-08-13')['fresh'])

    def test_default_cache_dates_cover_current_and_prior_ranking_windows(self):
        days = default_compare_dates(fipiran_store.date(2026, 8, 13))
        self.assertEqual(days, ['2026-08-13', '2026-07-13', '2026-06-12'])

    def test_old_calculation_version_is_not_served_as_stale_data(self):
        write_compare_cache('2026-08-13', {'items': []})
        with fipiran_store.connect() as db:
            db.execute('UPDATE fipiran_compare_cache SET source_revision=? WHERE requested_date=?',
                       ('quality-contract-v2-flow-point-in-time:old','2026-08-13'))
        self.assertIsNone(read_compare_cache('2026-08-13'))


class DynamicFieldFallbackTests(unittest.TestCase):
    def test_blank_current_aum_keeps_nearest_valid_observation(self):
        remembered = {}
        remember_field_fallback(
            remembered, 'fund-1',
            {'fundSize': 125_000, 'netAsset': 125_000},
            '2026-10-18', 1,
        )
        item = apply_field_fallbacks(
            {'name': 'صندوق', 'fundSize': 0, 'netAsset': None},
            remembered['fund-1'],
        )
        self.assertEqual(item['fundSize'], 125_000)
        self.assertEqual(item['netAsset'], 125_000)
        self.assertEqual(item['_rasadAumSource'], 'fipiran-fallback')
        self.assertEqual(item['_rasadAumDate'], '2026-10-18')

    def test_current_positive_value_is_not_replaced(self):
        item = apply_field_fallbacks(
            {'fundSize': 200_000},
            {'aum': {'date': '2026-10-18', 'values': {'fundSize': 125_000}}},
        )
        self.assertEqual(item['fundSize'], 200_000)
        self.assertNotIn('_rasadAumSource', item)


if __name__ == '__main__':
    unittest.main()
