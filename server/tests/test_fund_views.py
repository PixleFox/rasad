import json
import sys
import unittest
from pathlib import Path


SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from fund_views import detail_payload, light_payload, monthly_dividend_fixed_income_payload, rankings_payload  # noqa: E402


def item(reg_no, fund_type=6, value=100, aum=1000, day='2026-09-06'):
    return {
        'regNo': reg_no, '_rasadIdentityKey': f'reg:{reg_no}', 'name': f'صندوق {reg_no}',
        'fundType': fund_type, 'typeOfInvest': 'IssuanceAndCancellation',
        'fundSize': aum, 'cancelNav': value, '_rasadReturnValue': value,
        '_rasadDataDate': day, '_rasadReturnDate': day, 'manager': 'مدیر',
    }


def payload(day, items):
    return {'requestedDate': day, 'date': day, 'fetchedAt': f'{day}T08:00:00Z', 'items': items, 'coverage': {'sources': ['فیپیران']}}


class FundViewsTests(unittest.TestCase):
    def test_light_payload_has_only_initial_list_contract(self):
        result = light_payload(payload('2026-09-06', [item('1')]))['items'][0]
        self.assertEqual(result['id'], 'reg:1')
        self.assertIn('returns', result)
        self.assertNotIn('stock', result)
        self.assertNotIn('websiteAddress', result)

    def test_detail_returns_only_requested_identity(self):
        source = payload('2026-09-06', [item('1'), item('2')])
        self.assertEqual(detail_payload(source, 'reg:2')['item']['regNo'], '2')
        self.assertIsNone(detail_payload(source, 'reg:3'))

    def test_monthly_dividend_fixed_income_filters_sorts_and_keeps_purchase_route(self):
        monthly_issuance = item('1', fund_type=4)
        monthly_issuance.update({
            'annualEfficiency': 32.5,
            'dividendIntervalPeriod': 1,
            'websiteAddress': 'fund.example.ir',
        })
        monthly_etf = item('2', fund_type=4)
        monthly_etf.update({
            'annualEfficiency': 35.1,
            'dividendIntervalPeriod': 1,
            'typeOfInvest': 'Negotiable',
            'websiteAddress': 'etf.example.ir',
        })
        quarterly = item('3', fund_type=4)
        quarterly.update({'annualEfficiency': 99, 'dividendIntervalPeriod': 3})
        charity = item('4', fund_type=4)
        charity.update({'name': 'صندوق نیکوکاری نمونه', 'annualEfficiency': 40, 'dividendIntervalPeriod': 1})
        result = monthly_dividend_fixed_income_payload(payload(
            '2026-09-06', [monthly_issuance, monthly_etf, quarterly, charity]
        ))
        self.assertEqual([row['regNo'] for row in result['rows']], ['2', '1'])
        self.assertEqual(result['rows'][0]['purchaseMethod'], 'brokerage')
        self.assertIsNone(result['rows'][0]['website'])
        self.assertEqual(result['rows'][1]['purchaseMethod'], 'fund-website')
        self.assertEqual(result['rows'][1]['website'], 'fund.example.ir')

    def test_rankings_are_calculated_server_side_and_keep_unranked_rows(self):
        end = payload('2026-09-06', [item('1', value=130), item('2', value=105), item('3', value=None)])
        start = payload('2026-08-06', [item('1', value=100, day='2026-08-06'), item('2', value=100, day='2026-08-06'), item('3', value=None, day='2026-08-06')])
        prior = payload('2026-07-07', [item('1', value=95, day='2026-07-07'), item('2', value=80, day='2026-07-07'), item('3', value=None, day='2026-07-07')])
        result = rankings_payload(end, start, prior, 6, 'return', 'all')
        rows = {row['regNo']: row for row in result['items']}
        self.assertEqual((rows['1']['rank'], rows['2']['rank']), (1, 2))
        self.assertIsNone(rows['3']['rank'])
        self.assertEqual(len(rows), 3)
        self.assertTrue(result['coverage']['valid'])

    def test_611_light_rows_stay_under_320_kilobytes_with_return_provenance(self):
        source = payload('2026-09-06', [item(str(index)) for index in range(611)])
        encoded = json.dumps(light_payload(source), ensure_ascii=False, separators=(',', ':')).encode()
        self.assertLess(len(encoded), 320_000)


if __name__ == '__main__':
    unittest.main()
