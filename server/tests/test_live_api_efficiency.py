import math
import sqlite3
import unittest
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from unittest.mock import MagicMock, patch

import fipiran_store
from tsetmc_fund_store import adjusted_return_indexes


class PostgresAggregateAdapter:
    is_postgres = True

    def __init__(self, connection):
        self.connection = connection

    def execute(self, *args):
        return self.connection.execute(*args)


class LiveEfficiencyTests(unittest.TestCase):
    def test_overlapping_reads_share_work_but_next_read_is_fresh(self):
        today = datetime.now(fipiran_store.TEHRAN).date().isoformat()
        entered, release, joined = threading.Event(), threading.Event(), threading.Event()
        payload = {'items': [], 'fetchedAt': today}
        result = {'items': [], 'live': True}

        def build(*args):
            entered.set()
            self.assertTrue(release.wait(3))
            return result

        original_future = fipiran_store.Future

        class ObservedFuture(original_future):
            def result(self, *args, **kwargs):
                joined.set()
                return super().result(*args, **kwargs)

        with patch.object(fipiran_store, '_overlay_current_snapshot', side_effect=build) as calculate, \
             patch.object(fipiran_store, 'Future', ObservedFuture), \
             ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(fipiran_store.overlay_current_snapshot, payload, today)
            self.assertTrue(entered.wait(3))
            second = pool.submit(fipiran_store.overlay_current_snapshot, payload, today)
            self.assertTrue(joined.wait(3))
            release.set()
            self.assertEqual(first.result(), result)
            self.assertEqual(second.result(), result)
            self.assertEqual(calculate.call_count, 1)
            fipiran_store.overlay_current_snapshot(payload, today)
            self.assertEqual(calculate.call_count, 2)
        self.assertFalse(fipiran_store.LIVE_OVERLAY_PENDING)

    def test_failed_overlay_is_not_retained(self):
        today = datetime.now(fipiran_store.TEHRAN).date().isoformat()
        with patch.object(fipiran_store, '_overlay_current_snapshot', side_effect=RuntimeError('source failed')):
            with self.assertRaises(RuntimeError):
                fipiran_store.overlay_current_snapshot({'items': []}, today)
        self.assertFalse(fipiran_store.LIVE_OVERLAY_PENDING)

    def test_aggregate_preserves_adjusted_returns_and_cutoff(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.create_function('LN', 1, math.log)
        db.create_function('EXP', 1, math.exp)
        db.execute('CREATE TABLE fund_tsetmc_daily (fund_id TEXT, observation_date TEXT, closing_price REAL, yesterday_price REAL)')
        db.executemany('INSERT INTO fund_tsetmc_daily VALUES(?,?,?,?)', [
            ('a', '2026-11-01', 110, 100),
            ('a', '2026-11-02', 90, 100),
            ('a', '2026-11-03', 300, 100),  # split/outlier excluded
            ('a', '2026-11-04', 150, 100),  # future excluded
            ('b', '2026-11-01', 50, 100),   # inclusive guard boundaries
            ('b', '2026-11-02', 150, 100),
            ('c', '2026-11-01', 0, 100),
            ('c', '2026-11-02', 100, 0),
        ])
        expected = adjusted_return_indexes(db, '2026-11-03')
        aggregate = adjusted_return_indexes(PostgresAggregateAdapter(db), '2026-11-03')
        self.assertEqual(set(expected), set(aggregate))
        for fund, value in expected.items():
            self.assertAlmostEqual(value, aggregate[fund], places=12)
        self.assertAlmostEqual(aggregate['a'], .99)
        self.assertAlmostEqual(aggregate['b'], .75)

    def test_live_overlay_reads_current_identity_without_bootstrap(self):
        today = datetime.now(fipiran_store.TEHRAN).date().isoformat()
        db = MagicMock()
        db.__enter__.return_value = db
        db.execute.return_value.fetchall.return_value = [
            {'source': 'fipiran', 'source_key': 'reg:1', 'fund_id': 'reg:1'},
        ]
        source = {'date': today, 'fetchedAt': today, 'items': [
            {'regNo': '1', 'fundSize': 123},
        ]}
        payload = {'fetchedAt': today, 'items': [{'_rasadIdentityKey': 'reg:1'}]}
        with patch.object(fipiran_store, 'connect', return_value=db), \
             patch.object(fipiran_store, 'read_snapshot', return_value=source), \
             patch.object(fipiran_store, 'tsetmc_observations_for_date', return_value=({}, {})), \
             patch.object(fipiran_store, 'fund_master_identity_map', side_effect=AssertionError('bootstrap on live read')):
            result = fipiran_store.overlay_current_snapshot(payload, today)
        self.assertEqual(result['items'][0]['fundSize'], 123)
        self.assertEqual(db.execute.call_count, 1)
        self.assertTrue(db.execute.call_args.args[0].startswith('SELECT'))


if __name__ == '__main__':
    unittest.main()
