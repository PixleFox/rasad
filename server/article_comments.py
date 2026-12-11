"""Public article comments and authenticated reversible moderation."""
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import threading
import time
import unicodedata
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from http.cookies import CookieError, SimpleCookie

PUBLIC = '/api/article-comments'
ADMIN = PUBLIC + '/admin'
MODERATE = ADMIN + '/moderate'
BLOG_ROOT = Path(os.getenv('RASAD_BLOG_ROOT', '/var/www/html/blog'))
MAX_ID = 2**53 - 1
COOKIE = 'rasad_comment_session'
KEY = os.getenv('RASAD_COMMENTS_HMAC_KEY', '').encode() or secrets.token_bytes(32)

SCHEMA = '''
CREATE TABLE IF NOT EXISTS article_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    display_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0, 1)),
    moderated_at TEXT
);
CREATE INDEX IF NOT EXISTS article_comments_visible_idx ON article_comments(slug, hidden, id DESC);
CREATE TABLE IF NOT EXISTS article_comment_limits (
    session_key TEXT NOT NULL,
    network_key TEXT NOT NULL,
    message_key TEXT NOT NULL,
    created_epoch INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS article_comment_limits_time_idx ON article_comment_limits(created_epoch);
'''


def ensure_schema(db):
    # The shared db adapter migrates AUTOINCREMENT to PostgreSQL's SERIAL.
    db.executescript(SCHEMA)


class Invalid(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def valid_slug(value):
    return isinstance(value, str) and re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', value) is not None and len(value) <= 140


def article_exists(slug):
    return (BLOG_ROOT / slug / 'index.html').is_file()


def normalized(value, limit, multiline=False):
    if not isinstance(value, str):
        raise Invalid(400, 'invalid_comment')
    value = unicodedata.normalize('NFC', value.replace('\r\n', '\n').replace('\r', '\n')).strip()
    if len(value) > limit or any(
        unicodedata.category(char) in ('Cc', 'Cf', 'Cs')
        and char not in ('\u200c', '\u200d')
        and not (multiline and char in '\n\t')
        for char in value
    ):
        raise Invalid(400, 'invalid_comment')
    return value


def incoming_comment(data):
    if data.get('website', '') != '':
        raise Invalid(400, 'invalid_comment')
    slug = data.get('slug')
    if not valid_slug(slug):
        raise Invalid(400, 'invalid_slug')
    name = normalized(data.get('name', ''), 48)
    body = normalized(data.get('body', ''), 1200, multiline=True)
    if len(body) < 3 or not any(char.isalnum() for char in body) or len(body.splitlines()) > 24:
        raise Invalid(400, 'invalid_comment')
    if len(re.findall(r'(?:https?://|www\.)', body, re.I)) > 1:
        raise Invalid(400, 'invalid_comment')
    return slug, name or 'ناشناس', body


class Limiter:
    """Bounded process-local posting limits; IP addresses are never written to storage."""
    def __init__(self):
        self.lock = threading.Lock()
        self.total = deque()

    def allowed(self, now=None):
        now = time.monotonic() if now is None else now
        with self.lock:
            while self.total and self.total[0] <= now - 60:
                self.total.popleft()
            if len(self.total) >= 30:
                return False
            self.total.append(now)
            return True


LIMITER = Limiter()


def client_ip(handler):
    peer = handler.client_address[0]
    # Nginx exclusively reaches this server through loopback and overwrites X-Real-IP.
    forwarded = handler.headers.get('X-Real-IP') if ipaddress.ip_address(peer).is_loopback else None
    try:
        return ipaddress.ip_address(forwarded or peer).compressed
    except ValueError:
        return peer


def fingerprint(label, value):
    return hmac.new(KEY, f'{label}:{value}'.encode(), hashlib.sha256).hexdigest()


def valid_session(handler):
    try:
        cookies = SimpleCookie(handler.headers.get('Cookie', ''))
        item = cookies.get(COOKIE)
        if item is None:
            return None
        token, signature = item.value.split('.', 1)
        if re.fullmatch(r'[a-f0-9]{32}', token) and hmac.compare_digest(signature, fingerprint('session-token', token)):
            return token
    except (CookieError, ValueError):
        pass
    return None


def issue_session():
    token = secrets.token_hex(16)
    signed = f"{token}.{fingerprint('session-token', token)}"
    return f'{COOKIE}={signed}; Path={PUBLIC}; Max-Age=86400; Secure; HttpOnly; SameSite=Strict'


def insert_comment(db, slug, name, body, session, ip, now=None):
    """Serialize admission/deduplication and publishing in one transaction."""
    now = int(time.time()) if now is None else now
    when = datetime.fromtimestamp(now, timezone.utc).isoformat()
    client = fingerprint('rate-session', session)
    source = ipaddress.ip_address(ip)
    group = str(ipaddress.ip_network(f'{source}/64', strict=False)) if source.version == 6 else source.compressed
    network = fingerprint('rate-network', group)
    normalized_body = ' '.join(unicodedata.normalize('NFKC', body).casefold().replace('\u200c', '').replace('\u200d', '').split())
    message = fingerprint('rate-content', slug + '\n' + normalized_body)
    postgres = getattr(db, 'is_postgres', False)
    db.execute('BEGIN' if postgres else 'BEGIN IMMEDIATE')
    try:
        if postgres:
            # This very short lock also bounds the aggregate rate across workers.
            db.execute('SELECT pg_advisory_xact_lock(1976738842)')
        db.execute('DELETE FROM article_comment_limits WHERE created_epoch <= ?', (now - 600,))
        device = db.execute("""
          SELECT MAX(created_epoch) AS last_sent, COUNT(*) AS attempts
          FROM article_comment_limits WHERE session_key = ?
        """, (client,)).fetchone()
        already = db.execute("""
          SELECT 1 FROM article_comment_limits
          WHERE message_key = ? AND (session_key = ? OR network_key = ?) LIMIT 1
        """, (message, client, network)).fetchone()
        if already:
            raise Invalid(409, 'duplicate_comment')
        count = db.execute("""
          SELECT COUNT(*) AS attempts FROM article_comment_limits WHERE network_key = ?
        """, (network,)).fetchone()['attempts']
        if device['attempts'] >= 3 or count >= 12 or (
            device['last_sent'] is not None and device['last_sent'] > now - 20
        ):
            raise Invalid(429, 'rate_limited')
        row = db.execute("""
          INSERT INTO article_comments(slug, display_name, body, created_at)
          VALUES(?, ?, ?, ?) RETURNING id, display_name, body, created_at
        """, (slug, name, body, when)).fetchone()
        db.execute("""
          INSERT INTO article_comment_limits(session_key, network_key, message_key, created_epoch)
          VALUES(?, ?, ?, ?)
        """, (client, network, message, now))
        db.execute('COMMIT')
        return row
    except BaseException:
        db.execute('ROLLBACK')
        raise


def same_origin(handler):
    if handler.headers.get('Sec-Fetch-Site', '') == 'cross-site':
        return False
    origin = handler.headers.get('Origin')
    return origin is None or origin in ('https://ra100.ir', 'https://www.ra100.ir')


def json_body(handler):
    if not same_origin(handler):
        raise Invalid(403, 'invalid_origin')
    if handler.headers.get('Content-Type', '').split(';')[0].strip().lower() != 'application/json':
        raise Invalid(415, 'invalid_media')
    try:
        length = int(handler.headers.get('Content-Length', '0'))
        if length <= 0:
            raise Invalid(400, 'invalid_comment')
        if length > 8192:
            raise Invalid(413, 'invalid_comment')
        data = json.loads(handler.rfile.read(length))
        if not isinstance(data, dict):
            raise Invalid(400, 'invalid_comment')
        return data
    except (ValueError, UnicodeError):
        raise Invalid(400, 'invalid_comment')


def before_id(query):
    before = query.get('before', [''])[0]
    if not before:
        return MAX_ID
    if not isinstance(before, str) or not re.fullmatch(r'[0-9]{1,19}', before) or not 1 <= int(before) <= MAX_ID:
        raise Invalid(400, 'invalid_cursor')
    return int(before)


def article_page(db, query, admin):
    before = before_id(query)
    if admin:
        page_size = 30
        rows = db.execute("""
          SELECT id, slug, display_name, body, created_at, hidden, moderated_at
          FROM article_comments WHERE id < ? ORDER BY id DESC LIMIT ?
        """, (before, page_size + 1)).fetchall()
    else:
        slug = query.get('slug', [''])[0]
        if not valid_slug(slug):
            raise Invalid(400, 'invalid_slug')
        if not article_exists(slug):
            raise Invalid(404, 'unknown_article')
        page_size = 12
        rows = db.execute("""
          SELECT id, display_name, body, created_at FROM article_comments
          WHERE slug = ? AND hidden = 0 AND id < ? ORDER BY id DESC LIMIT ?
        """, (slug, before, page_size + 1)).fetchall()
    items = [dict(row) for row in rows[:page_size]]
    return {'items': items, 'nextCursor': items[-1]['id'] if len(rows) > page_size else None}


def handle(handler, path, query, method, connect):
    admin = path in (ADMIN, MODERATE)
    if admin and not handler.authorized():
        return handler.send_json(401, {'error': 'unauthorized'}, extra_headers={'WWW-Authenticate': 'Basic realm="Rasad Admin"'})
    try:
        if method == 'GET' and path in (PUBLIC, ADMIN):
            with connect() as db:
                page = article_page(db, query, admin)
            headers = {'Set-Cookie': issue_session()} if not admin and not valid_session(handler) else None
            return handler.send_json(200, page, extra_headers=headers)
        if method == 'POST' and path == PUBLIC:
            if not same_origin(handler):
                raise Invalid(403, 'invalid_origin')
            if not LIMITER.allowed():
                return handler.send_json(429, {'error': 'rate_limited'}, extra_headers={'Retry-After': '60'})
            slug, name, body = incoming_comment(json_body(handler))
            if not article_exists(slug):
                raise Invalid(404, 'unknown_article')
            session = valid_session(handler)
            if session is None:
                raise Invalid(400, 'session_required')
            with connect() as db:
                row = insert_comment(db, slug, name, body, session, client_ip(handler))
            return handler.send_json(201, {'item': dict(row)})
        if method == 'POST' and path == MODERATE:
            data = json_body(handler)
            item_id, hidden = data.get('id'), data.get('hidden')
            if type(item_id) is not int or not 1 <= item_id <= MAX_ID or type(hidden) is not bool:
                raise Invalid(400, 'invalid_moderation')
            when = datetime.now(timezone.utc).isoformat()
            with connect() as db:
                row = db.execute("""
                    UPDATE article_comments SET hidden = ?, moderated_at = ? WHERE id = ?
                    RETURNING id, slug, display_name, body, created_at, hidden, moderated_at
                """, (int(hidden), when, item_id)).fetchone()
            if row is None:
                raise Invalid(404, 'unknown_comment')
            return handler.send_json(200, {'item': dict(row)})
        return handler.send_json(405, {'error': 'method_not_allowed'})
    except Invalid as error:
        return handler.send_json(error.status, {'error': error.code}, extra_headers={'Retry-After': '20'} if error.status == 429 else None)
    except Exception:
        return handler.send_json(500, {'error': 'server_error'})
