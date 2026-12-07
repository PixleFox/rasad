import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fund_unit_adjustments import adjustment_factor, comparable_flow, comparable_return, suspected_unit_action


class UnitAdjustmentTests(unittest.TestCase):
    def event(self, factor=100, fund_id='ins:1', day='2026-09-02'):
        return dict(fundId=fund_id, effectiveDate=day, factor=factor,
                    status='confirmed', source='https://codal.ir/notice')

    def test_split_without_money_is_zero_only_when_confirmed(self):
        prior = dict(units=100, nav=10000)
        current = dict(units=10000, nav=100)
        self.assertEqual(comparable_flow('ins:1', prior, current, '2026-09-01', '2026-09-02', [self.event()]), (0, 'unit_action_adjusted'))
        self.assertEqual(comparable_flow('ins:1', prior, current, '2026-09-01', '2026-09-02', []), (None, 'unit_action_unverified'))

    def test_split_with_real_subscription_keeps_only_real_money(self):
        flow, _ = comparable_flow('ins:1', dict(units=100, nav=10000), dict(units=10500, nav=100), '2026-09-01', '2026-09-02', [self.event()])
        self.assertEqual(flow, 50000)

    def test_reverse_split(self):
        flow, _ = comparable_flow('ins:1', dict(units=10000, nav=100), dict(units=95, nav=10000), '2026-09-01', '2026-09-02', [self.event(.01)])
        self.assertEqual(flow, -50000)

    def test_scope_and_time_boundaries(self):
        a = self.event()
        self.assertEqual(adjustment_factor('ins:2', '2026-09-01', '2026-09-03', [a]), 1)
        self.assertEqual(adjustment_factor('ins:1', '2026-09-02', '2026-09-03', [a]), 1)
        self.assertEqual(adjustment_factor('ins:1', '2026-08-01', '2026-09-01', [a]), 1)
        self.assertEqual(adjustment_factor('ins:1', '2026-09-01', '2026-09-03', [dict(a, status='pending')]), 1)

    def test_multiple_actions_and_noninteger_factor(self):
        a, b = self.event(1.5), self.event(2, day='2026-09-03')
        self.assertEqual(adjustment_factor('ins:1', '2026-09-01', '2026-09-03', [a,b]), 3)

    def test_real_subscription_not_misclassified(self):
        self.assertFalse(suspected_unit_action(100, 200, 10000, 10100))
        self.assertEqual(comparable_flow('ins:1', dict(units=100,nav=10000),dict(units=200,nav=10100),ledger=[])[0],1010000)

    def test_do_not_mix_raw_prices_and_adjusted_indexes(self):
        a = dict(_rasadReturnSource='tsetmc-market', _rasadReturnValue=10000, _rasadReturnBasis='raw-price')
        b = dict(a, _rasadReturnValue=1.1, _rasadReturnBasis='adjusted-index')
        self.assertIsNone(comparable_return(a,b))
        self.assertAlmostEqual(comparable_return(dict(b,_rasadReturnValue=1), b), 10)


if __name__ == '__main__':
    unittest.main()
