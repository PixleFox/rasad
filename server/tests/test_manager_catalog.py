import json
import unittest
from manager_catalog import CATALOG, annotate_payload, manager_identity, resolve_manager


class ManagerCatalogTests(unittest.TestCase):
    def test_requested_aliases_are_one_identity(self):
        for aliases in [
            ['پاداش', 'گروه پاداش سرمایه', 'سبد گردان پاداش سرمایه', 'سرمایه گذاری پاداش سرمایه'],
            ['سبدگردان کورش', 'سبدگردان کوروش', 'شرکت سبدگردان کوروش (سهامی خاص)'],
            ['ایساتیس پویا', 'پویا کیش', 'سبد گردان ایساتیس پویا کیش'],
            ['سبدگردان تصمیم', 'سبدگردان تصمیم نگار ارزش آفرینان'],
            ['سبدگردان رایا سهم', 'سبدگردان رایاسهم'],
        ]:
            self.assertEqual(len({manager_identity(alias)[0] for alias in aliases}), 1)

    def test_every_registered_alias_roundtrips_and_names_are_stable(self):
        ids, names = set(), set()
        for entry in CATALOG['managers']:
            self.assertNotIn(entry['id'], ids)
            self.assertNotIn(entry['name'], names)
            ids.add(entry['id']); names.add(entry['name'])
            for alias in [entry['id'], entry['core'], entry['name'], *entry['aliases']]:
                actual = resolve_manager(alias)
                self.assertEqual(actual['id'], entry['id'], alias)
                self.assertEqual(actual['name'], entry['name'], alias)

    def test_same_word_is_not_permission_to_merge_distinct_companies(self):
        self.assertNotEqual(manager_identity('سبدگردان لقمان')[0], manager_identity('گروه سرمایه گذاری لقمان')[0])
        self.assertNotEqual(manager_identity('تامین سرمایه بانک مسکن')[0], manager_identity('گروه سرمایه گذاری مسکن')[0])
        self.assertNotEqual(manager_identity('سبدگردان رایا نیکان')[0], manager_identity('سبدگردان رایاسهم')[0])

    def test_unregistered_is_not_fuzzy_merged_and_placeholder_is_not_a_manager(self):
        self.assertFalse(resolve_manager('سبدگردان کوروش نوین')['registered'])
        self.assertNotEqual(manager_identity('سبدگردان کوروش نوین')[0], manager_identity('کوروش')[0])
        for placeholder in CATALOG['invalidNames']:
            self.assertFalse(manager_identity(placeholder)[0])

    def test_financial_values_and_fund_membership_unchanged(self):
        payload = {'date': '2026-11-08', 'items': [
            {'regNo': '1', 'manager': 'پاداش', 'fundSize': 123, 'netAsset': 123},
            {'regNo': '2', 'manager': 'سبد گردان پاداش سرمایه', 'fundSize': 456, 'cancelNav': 4},
        ]}
        original = json.loads(json.dumps(payload))
        result = annotate_payload(payload)
        self.assertEqual(payload, original)
        self.assertEqual(len(result['items']), 2)
        self.assertEqual(sum(row['fundSize'] for row in result['items']), 579)
        for before, after in zip(original['items'], result['items']):
            for key, value in before.items():
                if key != 'manager':
                    self.assertEqual(after[key], value)
            self.assertEqual(after['_rasadRawManager'], before['manager'])
        self.assertEqual(len({row['_rasadManagerId'] for row in result['items']}), 1)
        self.assertEqual(annotate_payload(result), result)


if __name__ == '__main__':
    unittest.main()
