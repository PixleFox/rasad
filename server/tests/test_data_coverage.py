import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fipiran_store import data_coverage  # noqa: E402


class DataCoverageContractTests(unittest.TestCase):
    def test_api_count_equals_current_fallback_plus_undated(self):
        items = [
            {'regNo': '1', '_rasadDataDate': '2026-09-06', '_rasadIdentitySource': 'fipiran'},
            {'regNo': '2', '_rasadDataDate': '2026-09-05', '_rasadReturnSource': 'tsetmc-market'},
            {'regNo': '3', '_rasadDataDate': None},
        ]
        coverage = data_coverage(items, '2026-09-06', '2026-09-06', '2026-09-06T12:00:00Z')
        self.assertEqual(coverage['total'], len(items))
        self.assertEqual(coverage['total'], coverage['current'] + coverage['fallback'] + coverage['undated'])
        self.assertTrue(coverage['valid'])
        self.assertEqual(set(coverage['sources']), {'فیپیران', 'TSETMC'})

    def test_same_name_distinct_identities_are_counted_separately(self):
        items = [
            {'regNo': '100', 'name': 'همنام', '_rasadDataDate': '2026-09-06'},
            {'regNo': '200', 'name': 'همنام', '_rasadDataDate': '2026-09-06'},
        ]
        coverage = data_coverage(items, '2026-09-06', '2026-09-06', None)
        self.assertEqual((coverage['total'], coverage['current']), (2, 2))


if __name__ == '__main__':
    unittest.main()
