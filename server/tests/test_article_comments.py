import io
import json
import sqlite3
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import article_comments as c


class Handler:
    def __init__(self, data=None, headers=None, authorized=False):
        content = json.dumps(data or {}).encode()
        self.headers = {'Content-Type': 'application/json', 'Content-Length': str(len(content)), **(headers or {})}
        self.rfile = io.BytesIO(content)
        self.client_address = ('127.0.0.1', 8123)
        self.auth = authorized

    def authorized(self):
        return self.auth

    def send_json(self, status, data, cache_control='no-store', extra_headers=None):
        return status, data, extra_headers or {}


class ArticleCommentsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        article = self.root / 'first-post'
        article.mkdir()
        (article / 'index.html').write_text('<article>Sample</article>')
        patcher = patch.object(c, 'BLOG_ROOT', self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        patcher = patch.object(c, 'LIMITER', c.Limiter())
        patcher.start()
        self.addCleanup(patcher.stop)
        with self.connect() as db:
            c.ensure_schema(db)
            c.ensure_schema(db)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.root / 'test.db', timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def call(self, path, method='GET', body=None, headers=None, auth=False, query=None):
        return c.handle(Handler(body, headers, auth), path, query or {}, method, self.connect)

    def visit(self):
        response = self.call(c.PUBLIC, query={'slug': ['first-post']})
        self.assertEqual(response[0], 200)
        cookie = response[2].get('Set-Cookie')
        self.assertIn('Secure; HttpOnly; SameSite=Strict', cookie)
        return {'Cookie': cookie.split(';', 1)[0], 'X-Real-IP': '203.0.113.8'}

    def test_publication_moderation_and_plain_text(self):
        headers = self.visit()
        message = '<b>متن عادی دیدگاه</b>'
        status, payload, _ = self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': message}, headers)
        self.assertEqual(status, 201)
        self.assertEqual(payload['item']['display_name'], 'ناشناس')
        self.assertEqual(payload['item']['body'], message)
        self.assertEqual(set(payload['item']), {'id', 'display_name', 'body', 'created_at'})
        first = self.call(c.PUBLIC, query={'slug': ['first-post']})
        self.assertEqual(first[1]['items'][0]['body'], message)
        self.assertEqual(self.call(c.ADMIN)[0], 401)
        self.assertEqual(self.call(c.MODERATE, 'POST', {'id': payload['item']['id'], 'hidden': True})[0], 401)
        self.assertEqual(self.call(c.MODERATE, 'POST', {'id': payload['item']['id'], 'hidden': True}, auth=True)[0], 200)
        self.assertEqual(self.call(c.PUBLIC, query={'slug': ['first-post']})[1]['items'], [])
        self.assertEqual(self.call(c.ADMIN, auth=True)[1]['items'][0]['hidden'], 1)
        self.assertEqual(self.call(c.MODERATE, 'POST', {'id': payload['item']['id'], 'hidden': False}, auth=True)[0], 200)
        self.assertEqual(len(self.call(c.PUBLIC, query={'slug': ['first-post']})[1]['items']), 1)

    def test_reject_invalid_and_cross_site(self):
        headers = self.visit()
        for body in ['', 'ab', 'x' * 1201]:
            self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': body}, headers)[0], 400)
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': '../first-post', 'body': 'hello'}, headers)[0], 400)
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'hello', 'website': 'spam'}, {})[0], 400)
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'hello'}, {'Origin': 'https://example.test'})[0], 403)
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'hello'}, {})[1]['error'], 'session_required')
        self.assertEqual(self.call(c.PUBLIC, query={'slug': ['missing']})[0], 404)
        self.assertEqual(self.call(c.PUBLIC, query={'slug': ['first-post'], 'before': ['99999999999999999999']})[0], 400)

    def test_atomic_cooldown_and_duplicates(self):
        headers = self.visit()
        def send(_):
            return self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'یک دیدگاه همزمان'}, headers)[0]
        with ThreadPoolExecutor(max_workers=8) as pool:
            codes = list(pool.map(send, range(8)))
        self.assertEqual(codes.count(201), 1)
        self.assertEqual(codes.count(409), 7)
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'متن متفاوت'}, headers)[0], 429)
        headers2 = {**headers, 'X-Real-IP': '203.0.113.9'}
        self.assertEqual(self.call(c.PUBLIC, 'POST', {'slug': 'first-post', 'body': 'متن متفاوت'}, headers2)[0], 429)

    def test_time_window_and_burst(self):
        with self.connect() as db:
            for t in (1000, 1021, 1042):
                c.insert_comment(db, 'first-post', 'نام', f'message {t}', 'session', '203.0.113.8', t)
            with self.assertRaises(c.Invalid) as ex:
                c.insert_comment(db, 'first-post', 'نام', 'fourth', 'session', '203.0.113.8', 1063)
            self.assertEqual(ex.exception.status, 429)
            self.assertIsNotNone(c.insert_comment(db, 'first-post', 'نام', 'next window', 'session', '203.0.113.8', 1601))
        limiter = c.Limiter()
        for _ in range(30): self.assertTrue(limiter.allowed(100))
        self.assertFalse(limiter.allowed(101))
        self.assertTrue(limiter.allowed(161))

    def test_proxy_only_trusts_loopback(self):
        h = Handler(headers={'X-Real-IP': '203.0.113.8', 'X-Forwarded-For': '203.0.113.9'})
        self.assertEqual(c.client_ip(h), '203.0.113.8')
        h.client_address = ('203.0.113.10', 1234)
        self.assertEqual(c.client_ip(h), '203.0.113.10')


if __name__ == '__main__':
    unittest.main()
