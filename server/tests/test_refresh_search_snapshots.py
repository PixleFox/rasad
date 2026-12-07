from datetime import date
import unittest

from refresh_search_snapshots import END, START, bank_snapshot, percent, replace_snapshot


class SearchSnapshotsTest(unittest.TestCase):
    def test_snapshot_is_visible_and_replacement_is_idempotent(self):
        original = '<div data-app-boot><h1>Page</h1></div><div data-prerender-content style="display:none">hidden</div>'
        content = START + '<section><table></table></section>' + END
        rendered = replace_snapshot(original, content)
        self.assertLess(rendered.index('<table>'), rendered.index('display:none'))
        self.assertEqual(rendered, replace_snapshot(rendered, content))
        self.assertEqual(rendered.replace("\n" + content + "\n", ''), original)

    def test_bank_freshness_and_monthly_distribution(self):
        bank = {"bank": "بانک", "source": "https://example.com/"}
        base = {"fundType": 4, "date": "2026-11-16", "monthlyEfficiency": 2.5}
        rows = [
            {**base, "regNo": 1, "name": "<ماهانه>", "dividendIntervalPeriod": 1},
            {**base, "regNo": 2, "name": "قدیمی", "date": "2026-10-16"},
            {**base, "regNo": 3, "name": "بدون تقسیم", "dividendIntervalPeriod": 0},
        ]
        rendered = bank_snapshot(rows, {"1": bank, "2": bank, "3": bank}, date(2026, 11, 16))
        self.assertNotIn("قدیمی", rendered)
        self.assertIn("&lt;ماهانه&gt;", rendered)
        self.assertEqual(rendered.count(percent(30)), 1)
        self.assertEqual(rendered.count(percent(((1.025)**12 - 1)*100)), 2)
