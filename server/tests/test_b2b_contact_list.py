import io
import json
import os
import sys
import tempfile
import time
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import b2b_api


class ContactListTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.environment = patch.dict(os.environ, {'RASAD_B2B_DB': str(Path(self.directory.name) / 'workspace.sqlite')})
        self.environment.start()
        with b2b_api.connect() as db:
            for account, token in [(1, 'a' * 43), (2, 'b' * 43)]:
                db.execute('INSERT INTO accounts VALUES (?,?,?,?)', (account, f'user{account}', b'x', b'y'))
                db.execute('INSERT INTO sessions VALUES (?,?,?)', (b2b_api.token_hash(token), account, int(time.time()) + 600))
        self.contact = {'fund': '123', 'fund_name': 'صندوق نمونه', 'holder': 'name:حقوقی نمونه', 'holder_name': 'حقوقی نمونه'}

    def tearDown(self):
        self.environment.stop()
        self.directory.cleanup()

    def post(self, route, data, token='a' * 43):
        class Handler:
            command = 'POST'
            client_address = ('127.0.0.1', 0)

            def send_json(self, status, body, **kwargs):
                self.result = (status, body)

        handler = Handler()
        body = json.dumps(data).encode()
        handler.rfile = io.BytesIO(body)
        handler.headers = Message()
        for key, value in {'Content-Type': 'application/json', 'Content-Length': str(len(body)), 'Cookie': f'rasad_b2b={token}', 'Origin': 'https://ra100.ir'}.items():
            handler.headers[key] = value
        b2b_api.handle(handler, b2b_api.PATH + route)
        return handler.result

    def test_quick_add_retry_preserves_existing_follow_up_and_commercial_terms(self):
        status, body = self.post('contact-list', self.contact)
        self.assertEqual(status, 200)
        original = body['relations'][0]
        updated = {**self.contact, 'stage': 'negotiation', 'contact': 'واحد مالی', 'notes': 'پیگیری ثبت‌شده',
                   'next_date': '2026-11-09', 'amount': '100', 'duration': '30', 'rate': '1.5', 'rebate': '0.1'}
        self.assertEqual(self.post('relations', updated)[0], 200)
        self.assertEqual(self.post('activities', {'relation': original['id'], 'event_date': '2026-11-07', 'channel': 'phone', 'outcome': 'تماس انجام شد'})[0], 200)
        for _ in range(2):
            status, body = self.post('contact-list', self.contact)
            self.assertEqual(status, 200)
            self.assertEqual(len(body['relations']), 1)
            row = body['relations'][0]
            self.assertEqual(row['id'], original['id'])
            for key in ('stage', 'contact', 'notes', 'next_date', 'amount', 'duration', 'rate', 'rebate'):
                self.assertEqual(row[key], updated[key])
            self.assertEqual(len(row['activities']), 1)

    def test_contact_list_is_private_and_selected_fund_is_part_of_its_identity(self):
        self.assertEqual(self.post('contact-list', self.contact)[0], 200)
        status, body = self.post('contact-list', self.contact, 'b' * 43)
        self.assertEqual(status, 200)
        self.assertEqual(len(body['relations']), 1)
        status, body = self.post('contact-list', {**self.contact, 'fund': '124'})
        self.assertEqual(status, 200)
        self.assertEqual(len(body['relations']), 2)
        self.assertEqual(self.post('contact-list', {**self.contact, 'fund': 'invalid'})[0], 400)

    def test_remove_is_private_retryable_and_can_be_added_again(self):
        _, body = self.post('contact-list', self.contact)
        original = body['relations'][0]
        self.assertEqual(self.post('contact-list/remove', {'relation': original['id']}, 'b' * 43)[0], 400)
        for _ in range(2):
            status, body = self.post('contact-list/remove', {'relation': original['id']})
            self.assertEqual(status, 200)
            self.assertEqual(body['relations'], [])
        status, body = self.post('contact-list', self.contact)
        self.assertEqual(status, 200)
        self.assertEqual(body['relations'][0]['id'], original['id'])


if __name__ == '__main__':
    unittest.main()
