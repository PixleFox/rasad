import gzip
import io
import json
import unittest
from http_transfer import prepare_json, read_json_response


class TransferTests(unittest.TestCase):
    def setUp(self):
        self.body = json.dumps({'funds': [{'aum': 100, 'name': 'صندوق'}] * 645}, ensure_ascii=False).encode()

    def test_gzip_roundtrip(self):
        status, body, headers = prepare_json(self.body, 'gzip, br')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        self.assertEqual(gzip.decompress(body), self.body)
        self.assertLess(len(body), len(self.body) // 5)

    def test_disabled_and_plain(self):
        for accept in ('', 'gzip;q=0', '*;q=1, gzip;q=0'):
            self.assertEqual(prepare_json(self.body, accept)[1], self.body)

    def test_unchanged_and_changed(self):
        _, _, headers = prepare_json(self.body, conditional=True)
        self.assertEqual(prepare_json(self.body, 'gzip', headers['ETag'], True)[0], 304)
        self.assertEqual(prepare_json(self.body + b' ', 'gzip', headers['ETag'], True)[0], 200)

    def test_private_not_conditional(self):
        status, _, headers = prepare_json(self.body, 'gzip', '*', False)
        self.assertEqual(status, 200)
        self.assertNotIn('ETag', headers)

    def test_upstream_gzip_and_plain(self):
        for encoding in ('gzip', ''):
            stream = io.BytesIO(gzip.compress(self.body) if encoding else self.body)
            stream.headers = {'Content-Encoding': encoding}
            self.assertEqual(read_json_response(stream), json.loads(self.body))


if __name__ == '__main__':
    unittest.main()
