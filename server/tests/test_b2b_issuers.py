import sys
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from refresh_b2b_issuers import market_issuers, people_from_board, recent_board_feed  # noqa: E402


class B2BIssuerTests(unittest.TestCase):
    def test_market_match_requires_exact_unique_legal_identity(self):
        holders = {
            'one': {'name': 'شرکت سرمایه گذاری نمونه-سهامی عام', 'kind': 'legal'},
            'two': {'name': 'شرکت سرمایه گذاری دیگر', 'kind': 'legal'},
            'three': {'name': 'سرمایه گذاری نمونه فردا', 'kind': 'legal'},
            'four': {'name': 'سرمایه گذاری نمونه', 'kind': 'real'},
        }
        issuers = [
            {'n': 'سرمايه گذاري نمونه', 'sy': 'ونمونه'},
            {'n': 'سرمایه گذاری دیگر', 'sy': 'ودیگر'},
            {'n': 'سرمایه گذاری دیگر', 'sy': 'ودیگرتست'},
        ]
        self.assertEqual(list(market_issuers(holders, issuers)), ['one'])

    def test_board_extracts_working_roles_without_identifier_columns(self):
        def row(values):
            return '<tr>' + ''.join(f'<td>{value}</td>' for value in values) + '</tr>'

        board = ['شرکت نمونه', 'شرکت نمونه', '12345678910', '', 'علی نمونه', '1000000000',
                 'رئیس هیئت‌مدیره', '', '', '', '', '', '', '', '']
        ceo = ['علی نمونه', '1000000000', '', '']
        html = '<table id="dgAssemblyBoardMember">' + row(board) + '</table>'
        html += '<span id="lblCeoTitle"></span><table id="Table3">' + row(ceo) + '</table>'
        self.assertEqual(people_from_board(html, 'https://codal.ir/', '1405/08/13'), [
            {'name': 'علی نمونه', 'role': 'رئیس هیئت مدیره و مدیرعامل', 'url': 'https://codal.ir/',
             'source': 'اطلاعیه رسمی کدال', 'date': '1405/08/13'},
        ])

    def test_monthly_shards_hold_the_same_date_window_and_bound_pages(self):
        with patch('refresh_b2b_issuers.search_board', return_value={'Letters': [], 'Page': 22}) as search:
            self.assertEqual(list(recent_board_feed(date(2026, 11, 5), 46, 3)), [])
            calls = [call.kwargs for call in search.call_args_list]
        self.assertEqual([call['PageNumber'] for call in calls], [11, 12, 13, 14, 15])
        self.assertEqual({call['ToDate'] for call in calls}, {'1405/08/10'})
