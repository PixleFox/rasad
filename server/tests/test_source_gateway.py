import sqlite3
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import source_gateway as gateway


class SourceGatewayTest(unittest.TestCase):
    def test_concurrent_misses_and_separate_freshness_limits(self):
        with tempfile.TemporaryDirectory() as directory:
            filename = Path(directory) / 'cache.sqlite'
            path = 'Instrument/GetInstrumentInfo/123'

            def connection():
                db = sqlite3.connect(filename)
                db.row_factory = sqlite3.Row
                return db

            def read(ttl=None):
                with connection() as db:
                    return gateway.get_tsetmc_json(db, path, ttl)

            def upstream(_):
                time.sleep(.05)
                return {'instrumentInfo': {'etfIssuedUnit': 100}}

            with patch.object(gateway, 'SCHEMA_READY', False), \
                    patch.object(gateway.urllib.request, 'urlopen') as urlopen, \
                    patch.object(gateway, 'read_json_response', side_effect=upstream):
                with ThreadPoolExecutor(max_workers=8) as pool:
                    statuses = [result[2] for result in pool.map(lambda _: read(), range(8))]
                self.assertEqual(statuses.count('upstream'), 1)
                self.assertEqual(statuses.count('fresh-cache'), 7)
                with connection() as db:
                    db.execute('UPDATE source_http_cache SET fetched_at=?', (
                        (datetime.now(timezone.utc) - timedelta(seconds=21)).isoformat(),))
                self.assertEqual(read()[2], 'fresh-cache')
                self.assertEqual(read(15)[2], 'upstream')
                self.assertEqual(urlopen.call_count, 2)
