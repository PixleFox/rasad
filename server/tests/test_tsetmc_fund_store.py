import sqlite3
import sys
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_master_store import ensure_schema as ensure_master_schema  # noqa: E402
from tsetmc_fund_store import (  # noqa: E402
    observations_for_date,
    overlay_tsetmc,
    save_fund_observation,
)


class TsetmcObservationContractTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        ensure_master_schema(self.db)
        self.db.execute('''
          INSERT INTO fund_master(
            fund_id, canonical_name, trade_method, ins_code, status,
            identity_source, locked_fields_json, first_seen, last_seen,
            created_at, updated_at
          ) VALUES('ins:1','صندوق تست','Negotiable','1','active','tsetmc','[]',
                   '2026-01-01','2026-08-13','2026-01-01','2026-08-13')
        ''')

    def tearDown(self):
        self.db.close()

    def test_aum_is_calculated_from_tsetmc_units_times_nav(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 200, 'zTitad': 300, 'etfUnitDeven': 20260811},
            {'pRedTran': 15000, 'pSubTran': 15100, 'deven': 20260811},
            [{'dEven': 20260811, 'pDrCotVal': 14900, 'pClosing': 14950}],
        )
        row = self.db.execute("SELECT * FROM fund_tsetmc_latest WHERE fund_id='ins:1'").fetchone()
        self.assertEqual(row['aum_rial'], 3_000_000)
        self.assertEqual(row['aum_date'], '2026-08-11')
        self.assertEqual(row['aum_source'], 'tsetmc-calculated')

    def test_aum_does_not_mix_pre_split_units_with_post_split_nav(self):
        with patch('fund_unit_adjustments.actions',return_value=[dict(
            fundId='ins:1',effectiveDate='2026-08-12',factor=100,
            status='confirmed',source='https://codal.ir/notice')]):
            save_fund_observation(self.db,'ins:1',
                {'etfIssuedUnit':200,'etfUnitDeven':20260811},
                {'pRedTran':100,'deven':20260812},[])
        row = self.db.execute("SELECT * FROM fund_tsetmc_latest WHERE fund_id='ins:1'").fetchone()
        self.assertEqual(row['aum_rial'],2000000)
        self.assertEqual(row['issued_units'],200)

    def test_market_price_is_not_mislabeled_as_aum_when_nav_is_empty(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 200, 'etfUnitDeven': 20260811},
            {},
            [{'dEven': 20260811, 'pDrCotVal': 10000, 'pClosing': 10000, 'zTotTran': 0}],
        )
        daily, latest = observations_for_date(self.db, date(2026, 8, 13))
        item = overlay_tsetmc({'ins:1': {}}, daily, latest, date(2026, 8, 13))['ins:1']
        self.assertNotIn('fundSize', item)
        self.assertNotIn('_rasadAumSource', item)
        self.assertEqual(item['_rasadReturnSource'], 'tsetmc-market')

    def test_tsetmc_overrides_fipiran_field_by_field(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 200, 'etfUnitDeven': 20260811},
            {'pRedTran': 15000, 'deven': 20260811},
            [{'dEven': 20260811, 'pDrCotVal': 14900}],
        )
        daily, latest = observations_for_date(self.db, date(2026, 8, 13))
        items = {'ins:1': {
            'fundSize': 999, 'investedUnits': 10, 'cancelNav': 100, 'statisticalNav': 16000,
            '_rasadDataDate': '2026-08-13',
        }}
        item = overlay_tsetmc(items, daily, latest, date(2026, 8, 13))['ins:1']
        self.assertEqual(item['fundSize'], 3_000_000)
        self.assertEqual(item['investedUnits'], 200)
        self.assertEqual(item['_rasadFlowUnits'], 10)
        self.assertEqual(item['cancelNav'], 15000)
        self.assertEqual(item['statisticalNav'], 16000)
        self.assertEqual(item['_rasadReturnValue'], 14900)
        self.assertEqual(item['_rasadAumSource'], 'tsetmc-calculated')
        self.assertEqual(item['_rasadReturnSource'], 'tsetmc-market')

    def test_zero_tsetmc_values_never_replace_valid_fallback(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 0, 'etfUnitDeven': 20260811},
            {'pRedTran': 0, 'deven': 20260811},
            [],
        )
        daily, latest = observations_for_date(self.db, date(2026, 8, 13))
        item = overlay_tsetmc({'ins:1': {
            'fundSize': 999, 'cancelNav': 100, '_rasadDataDate': '2026-08-10',
        }}, daily, latest, date(2026, 8, 13))['ins:1']
        self.assertEqual(item['fundSize'], 999)
        self.assertEqual(item['cancelNav'], 100)
        self.assertEqual(item['_rasadAumSource'], 'fipiran-fallback')

    def test_leveraged_fund_keeps_whole_fund_aum(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 200, 'etfUnitDeven': 20260811},
            {'pRedTran': 15000, 'deven': 20260811},
            [{'dEven': 20260811, 'pDrCotVal': 14900}],
        )
        daily, latest = observations_for_date(self.db, date(2026, 8, 13))
        item = overlay_tsetmc({'ins:1': {
            'fundType': 22, 'fundSize': 9_000_000, 'netAsset': 9_000_000,
            'investedUnits': 500, '_rasadDataDate': '2026-08-13', 'date': '2026-08-12',
        }}, daily, latest, date(2026, 8, 13))['ins:1']
        self.assertEqual(item['fundSize'], 9_000_000)
        self.assertEqual(item['netAsset'], 9_000_000)
        self.assertEqual(item['_rasadAumSource'], 'fipiran-total-leveraged')
        self.assertEqual(item['_rasadAumDate'], '2026-08-12')

        undated = overlay_tsetmc({'ins:1': {
            'fundType': 22, 'fundSize': 9_000_000, '_rasadDataDate': '2026-08-13',
        }}, daily, latest, date(2026, 8, 13))['ins:1']
        self.assertIsNone(undated['_rasadAumDate'])

    def test_current_nav_does_not_leak_into_older_historical_date(self):
        save_fund_observation(
            self.db, 'ins:1',
            {'etfIssuedUnit': 200, 'etfUnitDeven': 20260811},
            {'pRedTran': 15000, 'deven': 20260811},
            [
                {'dEven': 20260701, 'pDrCotVal': 12000},
                {'dEven': 20260811, 'pDrCotVal': 14900},
            ],
        )
        daily, latest = observations_for_date(self.db, date(2026, 7, 2))
        self.assertEqual(daily['ins:1']['observation_date'], '2026-07-01')
        self.assertNotIn('ins:1', latest)

    def test_adjusted_return_index_survives_a_unit_split(self):
        save_fund_observation(
            self.db, 'ins:1', {}, {}, [
                {'dEven': 20260901, 'pDrCotVal': 1_100_000, 'pClosing': 1_100_000, 'priceYesterday': 1_000_000},
                # Raw price falls by ~99%, but TSETMC's adjusted yesterday
                # price shows the real daily move after the split.
                {'dEven': 20260928, 'pDrCotVal': 14_100, 'pClosing': 14_000, 'priceYesterday': 13_500},
            ],
        )
        daily, latest = observations_for_date(self.db, date(2026, 9, 28))
        item = overlay_tsetmc({'ins:1': {}}, daily, latest, date(2026, 9, 28))['ins:1']
        self.assertAlmostEqual(item['_rasadReturnValue'], 1.1 * (14_000 / 13_500))
        self.assertEqual(item['_rasadReturnSource'], 'tsetmc-market')
        self.assertEqual(item['_rasadReturnBasis'], 'adjusted-index')

    def test_second_overlay_does_not_relabel_tsetmc_units_as_fipiran(self):
        original = {'investedUnits': 100, 'cancelNav': 10000, 'date': '2026-09-01'}
        latest = {'ins:1': {'issued_units': 200, 'units_date': '2026-09-02', 'redemption_nav': 11000, 'nav_date': '2026-09-02'}}
        first = overlay_tsetmc({'ins:1': original}, {}, latest, '2026-09-02')
        second = overlay_tsetmc(first, {}, latest, '2026-09-02')['ins:1']
        self.assertEqual(second['_rasadFlowUnits'], 100)
        self.assertEqual(second['_rasadFlowNav'], 10000)
        self.assertEqual(second['_rasadFlowUnitsDate'], '2026-09-01')


if __name__ == '__main__':
    unittest.main()
