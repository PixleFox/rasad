"""Private B2B workspace for Rasad marketing accounts."""
import hashlib
import hmac
import io
import json
import math
import os
import re
import secrets
import sqlite3
import time
from threading import BoundedSemaphore
import zipfile
from contextlib import closing
from datetime import date
from http.cookies import SimpleCookie, CookieError
from xml.sax.saxutils import escape

PATH = '/api/b2b/'
COOKIE = 'rasad_b2b'
TTL = 7 * 86400
HASH_SLOTS = BoundedSemaphore(3)
STAGES = {'new': 'جدید', 'contacted': 'تماس گرفته شد', 'proposal': 'پیشنهاد ارسال شد',
          'negotiation': 'در مذاکره', 'won': 'تخصیص انجام شد', 'lost': 'منتفی', 'archived': 'بایگانی'}
CHANNELS = {'phone': 'تلفن', 'email': 'ایمیل', 'meeting': 'جلسه', 'message': 'پیام', 'other': 'سایر'}
SCHEMA = '''
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password BLOB NOT NULL, salt BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS attempts (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS relations (
    id INTEGER PRIMARY KEY, account INTEGER NOT NULL, fund TEXT NOT NULL, holder TEXT NOT NULL,
    fund_name TEXT NOT NULL, holder_name TEXT NOT NULL, stage TEXT NOT NULL, contact TEXT NOT NULL,
    next_date TEXT NOT NULL, notes TEXT NOT NULL, updated INTEGER NOT NULL,
    UNIQUE (account, fund, holder)
);
CREATE TABLE IF NOT EXISTS terms (
    relation INTEGER PRIMARY KEY, amount TEXT NOT NULL, duration TEXT NOT NULL,
    rate TEXT NOT NULL, rebate TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY, relation INTEGER NOT NULL, event_date TEXT NOT NULL, channel TEXT NOT NULL,
    contact TEXT NOT NULL, outcome TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activities_relation ON activities(relation, event_date);
CREATE TABLE IF NOT EXISTS entities (
    id INTEGER PRIMARY KEY, account INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
    contact TEXT NOT NULL, notes TEXT NOT NULL, UNIQUE(account, kind, name)
);
CREATE TABLE IF NOT EXISTS connections (
    id INTEGER PRIMARY KEY, account INTEGER NOT NULL, source INTEGER NOT NULL, target INTEGER NOT NULL,
    label TEXT NOT NULL, role TEXT NOT NULL, notes TEXT NOT NULL, UNIQUE(account, source, target, label)
);
CREATE TABLE IF NOT EXISTS entity_market_refs (
    account INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, entity INTEGER UNIQUE NOT NULL,
    PRIMARY KEY (account, kind, ref)
);
CREATE TABLE IF NOT EXISTS graph_market (relation INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS removed_contacts (relation INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS graph_imports (account INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, account INTEGER NOT NULL, title TEXT NOT NULL, entity INTEGER,
    due TEXT NOT NULL, status TEXT NOT NULL, notes TEXT NOT NULL
);
'''


def connect():
    db = sqlite3.connect(os.environ.get('RASAD_B2B_DB', '/var/lib/rasad/b2b/workspace.sqlite'), timeout=8)
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    return db


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024**2)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def field(data, key, size, required=False):
    value = data.get(key, '')
    if not isinstance(value, str) or len(value) > size or (required and not value.strip()):
        raise ValueError(key)
    return value.strip()


def day(data, key, required=False):
    value = field(data, key, 10, required)
    if value and date.fromisoformat(value).isoformat() != value:
        raise ValueError(key)
    return value


def reserve_attempt(db, bucket, now, limit):
    row = db.execute('''
      INSERT INTO attempts VALUES (?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<?
      RETURNING count
    ''', (bucket, now + 900, limit)).fetchone()
    return row is not None


def lookup_session(handler, db, now):
    cookies = SimpleCookie()
    try:
        cookies.load(handler.headers.get('Cookie', ''))
    except CookieError:
        return None, ''
    cookie = cookies.get(COOKIE)
    if not cookie or not re.fullmatch(r'[\w-]{43}', cookie.value, re.ASCII):
        return None, ''
    digest = token_hash(cookie.value)
    user = db.execute('''SELECT accounts.id, username FROM sessions JOIN accounts ON accounts.id=sessions.account
                         WHERE token=? AND expires>?''', (digest, now)).fetchone()
    return user, digest


def cookie(token, seconds):
    return f'{COOKIE}={token}; Path={PATH}; Max-Age={seconds}; HttpOnly; Secure; SameSite=Strict'


def term(data, name, maximum, integer=False):
    value = field(data, name, 20)
    pattern = r'[0-9]+' if integer else r'[0-9]+(?:\.[0-9]{1,6})?'
    if value and (not re.fullmatch(pattern, value) or float(value) > maximum):
        raise ValueError(name)
    return value


def list_relations(db, account):
    relations = [dict(row) for row in db.execute(
        '''SELECT r.id,fund,holder,fund_name,holder_name,stage,contact,next_date,notes,updated,amount,duration,rate,rebate
           FROM relations r LEFT JOIN terms t ON t.relation=r.id
           WHERE r.account=? AND NOT EXISTS (SELECT 1 FROM removed_contacts d WHERE d.relation=r.id)
           ORDER BY updated DESC,r.id DESC''',
        (account,))]
    logs = {relation['id']: [] for relation in relations}
    for row in db.execute('''SELECT a.* FROM activities a JOIN relations r ON r.id=a.relation
                             WHERE r.account=? ORDER BY a.event_date DESC,a.id DESC''', (account,)):
        logs[row['relation']].append(dict(row))
    for relation in relations:
        relation['activities'] = logs[relation['id']]
    return relations


KINDS = {'person': 'شخص', 'company': 'سازمان', 'fund': 'صندوق'}
TASK_STATES = {'todo': 'برای انجام', 'doing': 'در حال انجام', 'done': 'انجام شد'}


def owned(db, table, account, key):
    if type(key) is not int or not db.execute(f'SELECT 1 FROM {table} WHERE account=? AND id=?', (account, key)).fetchone():
        raise ValueError('record')
    return key


def entity_id(db, account, kind, name):
    db.execute("INSERT OR IGNORE INTO entities(account,kind,name,contact,notes) VALUES (?,?,?,'','')",
               (account, kind, name))
    return db.execute('SELECT id FROM entities WHERE account=? AND kind=? AND name=?', (account, kind, name)).fetchone()[0]


def link_market_relation(db, account, relation, fund, holder):
    if not db.execute('INSERT OR IGNORE INTO graph_market VALUES (?)', (relation,)).rowcount:
        return
    source = entity_id(db, account, 'company', holder)
    target = entity_id(db, account, 'fund', fund)
    db.execute("INSERT OR IGNORE INTO connections(account,source,target,label,role,notes) VALUES (?,?,?,'پیگیری سرمایه‌گذاری','','')",
               (account, source, target))


def graph(db, account):
    if not db.execute('SELECT 1 FROM graph_imports WHERE account=?', (account,)).fetchone():
        for relation, fund, holder in db.execute('SELECT id,fund_name,holder_name FROM relations WHERE account=?', (account,)):
            link_market_relation(db, account, relation, fund, holder)
        db.execute('INSERT OR IGNORE INTO graph_imports VALUES (?)', (account,))
        db.commit()
    result = {table: [dict(row) for row in db.execute(f'SELECT * FROM {table} WHERE account=? ORDER BY id DESC', (account,))]
              for table in ('connections', 'tasks')}
    result['entities'] = [dict(row) for row in db.execute('''
        SELECT e.*, m.ref AS market_ref FROM entities e LEFT JOIN entity_market_refs m
          ON e.account=m.account AND e.id=m.entity WHERE e.account=? ORDER BY e.id DESC
    ''', (account,))]
    return result


def connection_entity(db, account, value):
    if not isinstance(value, dict):
        return owned(db, 'entities', account, value)
    kind = field(value, 'kind', 10, True)
    name = field(value, 'name', 300, True)
    ref = field(value, 'ref', 300)
    contact = field(value, 'contact', 500)
    if kind not in KINDS or (ref and (kind == 'person' or (kind == 'fund' and not re.fullmatch(r'[0-9]{1,20}', ref)))):
        raise ValueError('entity')
    if not ref:
        entity = entity_id(db, account, kind, name)
        if contact:
            db.execute("UPDATE entities SET contact=? WHERE account=? AND id=? AND contact=''", (contact, account, entity))
        return entity
    existing = db.execute('SELECT entity FROM entity_market_refs WHERE account=? AND kind=? AND ref=?',
                          (account, kind, ref)).fetchone()
    if existing:
        return existing['entity']
    entity = entity_id(db, account, kind, name)
    if db.execute('SELECT 1 FROM entity_market_refs WHERE entity=?', (entity,)).fetchone():
        suffix = hashlib.sha256(ref.encode()).hexdigest()[:8]
        entity = entity_id(db, account, kind, f'{name[:289]} · {suffix}')
    db.execute('INSERT INTO entity_market_refs VALUES (?,?,?,?)', (account, kind, ref, entity))
    return entity


def save_graph(db, account, route, data):
    key = data.get('id')
    if route == 'entities':
        kind = field(data, 'kind', 10, True)
        if kind not in KINDS:
            raise ValueError('kind')
        fields = (field(data, 'name', 300, True), field(data, 'contact', 500), field(data, 'notes', 4000))
        if key is None:
            db.execute('INSERT INTO entities(account,kind,name,contact,notes) VALUES (?,?,?,?,?)', (account, kind, *fields))
        else:
            db.execute('UPDATE entities SET name=?,contact=?,notes=? WHERE account=? AND id=?',
                       (*fields, account, owned(db, 'entities', account, key)))
    elif route == 'connections':
        if data.get('remove') is True:
            db.execute('DELETE FROM connections WHERE account=? AND id=?',
                       (account, owned(db, 'connections', account, key)))
            return
        source = connection_entity(db, account, data.get('source'))
        target = connection_entity(db, account, data.get('target'))
        if source == target:
            raise ValueError('connection')
        fields = (source, target, field(data, 'label', 100, True), field(data, 'role', 150), field(data, 'notes', 4000))
        if key is None:
            db.execute('INSERT INTO connections(account,source,target,label,role,notes) VALUES (?,?,?,?,?,?)',
                       (account, *fields))
        else:
            db.execute('UPDATE connections SET source=?,target=?,label=?,role=?,notes=? WHERE account=? AND id=?',
                       (*fields, account, owned(db, 'connections', account, key)))
    elif route == 'tasks':
        entity = data.get('entity')
        if entity is not None:
            owned(db, 'entities', account, entity)
        status = field(data, 'status', 10, True)
        if status not in TASK_STATES:
            raise ValueError('status')
        fields = (field(data, 'title', 200, True), entity, day(data, 'due'), status, field(data, 'notes', 4000))
        if key is None:
            db.execute('INSERT INTO tasks(account,title,entity,due,status,notes) VALUES (?,?,?,?,?,?)', (account, *fields))
        else:
            db.execute('UPDATE tasks SET title=?,entity=?,due=?,status=?,notes=? WHERE account=? AND id=?',
                       (*fields, account, owned(db, 'tasks', account, key)))


def workbook(sheets, *, table=False):
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
    types = 'http://schemas.openxmlformats.org/package/2006/content-types'
    clean = lambda value: escape(re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]', '', str(value)))
    def cell(value):
        if isinstance(value, (int, float)):
            return f'<c><v>{value}</v></c>'
        return f'<c t="inlineStr"><is><t xml:space="preserve">{clean(value)}</t></is></c>'

    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as file:
        ids = range(1, len(sheets) + 1)
        file.writestr('[Content_Types].xml', f'<Types xmlns="{types}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                      ''.join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in ids) + '</Types>')
        file.writestr('_rels/.rels', f'<Relationships xmlns="{pkg}"><Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        file.writestr('xl/workbook.xml', f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets>' +
                      ''.join(f'<sheet name="{name}" sheetId="{i}" r:id="rId{i}"/>' for i, (name, _) in enumerate(sheets, 1)) + '</sheets></workbook>')
        file.writestr('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{pkg}">' +
                      ''.join(f'<Relationship Id="rId{i}" Type="{rel}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in ids) + '</Relationships>')
        for i, (_, rows) in enumerate(sheets, 1):
            pane, columns, filters = '', '', ''
            if table:
                pane = '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
                widths = [min(56, max(12, max(len(str(value)) for value in col) + 4)) for col in zip(*rows)]
                columns = '<cols>' + ''.join(
                    f'<col min="{n}" max="{n}" width="{width}" customWidth="1"/>' for n, width in enumerate(widths, 1)
                ) + '</cols>'
                filters = f'<autoFilter ref="A1:{chr(64 + len(widths))}{len(rows)}"/>'
            sheet = ''.join(f'<row r="{n}">' + ''.join(cell(value) for value in row) + '</row>' for n, row in enumerate(rows, 1))
            file.writestr(f'xl/worksheets/sheet{i}.xml', f'<worksheet xmlns="{ns}"><sheetViews><sheetView workbookViewId="0" rightToLeft="1">{pane}</sheetView></sheetViews>{columns}<sheetData>{sheet}</sheetData>{filters}</worksheet>')
    return output.getvalue()


def export(handler, relations, workspace):
    overview = [['صندوق', 'سرمایه‌گذار', 'مرحله', 'مسیر ارتباط', 'پیگیری بعدی (میلادی)', 'یادداشت', 'مبلغ (میلیارد تومان)', 'مدت (روز)', 'نرخ بازاریابی سالانه (درصد)', 'برگشت کارمزد (میلیارد تومان)']]
    history = [['صندوق', 'سرمایه‌گذار', 'تاریخ (میلادی)', 'کانال', 'مخاطب', 'نتیجه']]
    for row in relations:
        overview.append([row['fund_name'], row['holder_name'], STAGES[row['stage']], row['contact'], row['next_date'], row['notes'], *[float(row[key]) if row[key] else '' for key in ('amount', 'duration', 'rate', 'rebate')]])
        history.extend([row['fund_name'], row['holder_name'], entry['event_date'], CHANNELS[entry['channel']], entry['contact'], entry['outcome']] for entry in row['activities'])
    names = {item['id']: item['name'] for item in workspace['entities']}
    people = [['نوع', 'نام', 'مسیر ارتباط', 'یادداشت'], *[[KINDS[r['kind']], r['name'], r['contact'], r['notes']] for r in workspace['entities']]]
    edges = [['مبدأ', 'مقصد', 'نوع رابطه', 'سمت', 'یادداشت'], *[[names[r['source']], names[r['target']], r['label'], r['role'], r['notes']] for r in workspace['connections']]]
    tasks = [['تسک', 'پرونده', 'موعد (میلادی)', 'وضعیت', 'یادداشت'], *[[r['title'], names.get(r['entity'], ''), r['due'], TASK_STATES[r['status']], r['notes']] for r in workspace['tasks']]]
    sheets = [('پیگیری سرمایه‌گذاری', overview), ('تماس‌ها', history), ('پرونده‌ها', people), ('روابط', edges), ('تسک‌ها', tasks)]
    return send_workbook(handler, workbook(sheets), 'rasad-b2b.xlsx')


def send_workbook(handler, body, filename):
    handler.send_response(200)
    handler.send_header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    handler.send_header('Content-Disposition', f'attachment; filename="{filename}"')
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('Content-Length', str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def export_holdings(handler, data):
    columns, rows = data.get('columns'), data.get('rows')
    if not isinstance(columns, list) or not 1 <= len(columns) <= 12 or any(
        not isinstance(label, str) or not 1 <= len(label) <= 150 for label in columns
    ):
        raise ValueError('columns')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1000:
        raise ValueError('rows')
    for row in rows:
        if not isinstance(row, list) or len(row) != len(columns):
            raise ValueError('row')
        for value in row:
            if value is None or isinstance(value, str) and len(value) <= 1000:
                continue
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ValueError('cell')
    sheet = [columns, *[['' if value is None else value for value in row] for row in rows]]
    return send_workbook(handler, workbook([('دارایی‌ها', sheet)], table=True), 'rasad-holdings.xlsx')


def handle(handler, path):
    reply = handler.send_json
    route = path.removeprefix(PATH)
    now = int(time.time())
    try:
        with closing(connect()) as db, db:
            user, digest = lookup_session(handler, db, now)
            if handler.command == 'GET':
                if route == 'session':
                    return reply(200, {'user': user['username'] if user else None})
                if not user:
                    return reply(401, {'error': 'login_required'})
                if route == 'relations':
                    return reply(200, {'relations': list_relations(db, user['id'])})
                if route == 'export':
                    return export(handler, list_relations(db, user['id']), graph(db, user['id']))
                if route == 'workspace':
                    return reply(200, graph(db, user['id']))
                return reply(404, {'error': 'not_found'})

            origin = handler.headers.get('Origin')
            if origin and origin not in ('https://ra100.ir', 'https://www.ra100.ir') and not (
                os.environ.get('RASAD_B2B_ALLOW_LOCAL') == '1' and re.fullmatch(r'http://(?:localhost|127\.0\.0\.1):[0-9]+', origin)
            ):
                return reply(403, {'error': 'invalid_request'})
            if handler.headers.get_content_type() != 'application/json':
                return reply(415, {'error': 'invalid_request'})
            if route == 'holdings-export' and not user:
                return reply(401, {'error': 'login_required'})
            length = int(handler.headers.get('Content-Length', '0'))
            if not 0 < length <= (256_000 if route == 'holdings-export' else 16000):
                return reply(400, {'error': 'invalid_request'})
            data = json.loads(handler.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError('body')
            if route in ('register', 'login'):
                username = field(data, 'username', 64, True).lower()
                password = data.get('password')
                if not re.fullmatch(r'[a-z0-9_.-]{4,64}', username) or not isinstance(password, str) or not 12 <= len(password) <= 128:
                    raise ValueError('credentials')
                ip = handler.headers.get('X-Real-IP', handler.client_address[0])
                db.execute('DELETE FROM attempts WHERE expires<=?', (now,))
                allowed = reserve_attempt(db, f'ip:{ip}', now, 30) and reserve_attempt(db, f'user:{username}', now, 10)
                db.commit()
                if not allowed:
                    return reply(429, {'error': 'rate_limit'})
                account = db.execute('SELECT * FROM accounts WHERE username=?', (username,)).fetchone()
                salt = account['salt'] if account else secrets.token_bytes(16)
                if not HASH_SLOTS.acquire(blocking=False):
                    return reply(429, {'error': 'rate_limit'})
                try:
                    hashed = password_hash(password, salt)
                finally:
                    HASH_SLOTS.release()
                if route == 'register':
                    cursor = db.execute('INSERT OR IGNORE INTO accounts(username,password,salt) VALUES (?,?,?)', (username, hashed, salt))
                    if not cursor.rowcount:
                        return reply(409, {'error': 'name_taken'})
                    account_id = cursor.lastrowid
                elif not account or not hmac.compare_digest(account['password'], hashed):
                    return reply(401, {'error': 'bad_credentials'})
                else:
                    account_id = account['id']
                token = secrets.token_urlsafe(32)
                db.execute('DELETE FROM sessions WHERE expires<=? OR token=?', (now, digest))
                db.execute('INSERT INTO sessions VALUES (?,?,?)', (token_hash(token), account_id, now + TTL))
                db.commit()
                return reply(200, {'user': username}, extra_headers={'Set-Cookie': cookie(token, TTL)})
            if not user:
                return reply(401, {'error': 'login_required'})
            if route == 'holdings-export':
                return export_holdings(handler, data)
            if route == 'logout':
                db.execute('DELETE FROM sessions WHERE token=?', (digest,))
                db.commit()
                return reply(200, {'ok': True}, extra_headers={'Set-Cookie': cookie('', 0)})
            if route in ('entities', 'connections', 'tasks'):
                save_graph(db, user['id'], route, data)
                db.commit()
                return reply(200, graph(db, user['id']))
            if route == 'contact-list/remove':
                relation_id = owned(db, 'relations', user['id'], data.get('relation'))
                db.execute('INSERT OR IGNORE INTO removed_contacts VALUES (?)', (relation_id,))
            elif route == 'contact-list':
                fund = field(data, 'fund', 30, True)
                holder = field(data, 'holder', 300, True)
                fund_name = field(data, 'fund_name', 150, True)
                holder_name = field(data, 'holder_name', 300, True)
                if not re.fullmatch(r'[0-9]{1,20}', fund):
                    raise ValueError('fund')
                cursor = db.execute('''INSERT OR IGNORE INTO relations
                    (account,fund,holder,fund_name,holder_name,stage,contact,next_date,notes,updated)
                    VALUES (?,?,?,?,?,'new','','','',?)''',
                    (user['id'], fund, holder, fund_name, holder_name, now))
                if cursor.rowcount:
                    relation_id = cursor.lastrowid
                    db.execute("INSERT INTO terms VALUES (?,'','','','')", (relation_id,))
                    link_market_relation(db, user['id'], relation_id, fund_name, holder_name)
                db.execute('''DELETE FROM removed_contacts WHERE relation IN
                    (SELECT id FROM relations WHERE account=? AND fund=? AND holder=?)''',
                    (user['id'], fund, holder))
            elif route == 'relations':
                fund = field(data, 'fund', 30, True)
                holder = field(data, 'holder', 300, True)
                stage = field(data, 'stage', 20, True)
                if not re.fullmatch(r'[0-9]{1,20}', fund) or stage not in STAGES:
                    raise ValueError('relation')
                fields = (user['id'], fund, holder, field(data, 'fund_name', 150, True), field(data, 'holder_name', 300, True),
                          stage, field(data, 'contact', 500), day(data, 'next_date'), field(data, 'notes', 4000), now)
                db.execute('''INSERT INTO relations(account,fund,holder,fund_name,holder_name,stage,contact,next_date,notes,updated)
                  VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account,fund,holder) DO UPDATE SET stage=excluded.stage,
                  contact=excluded.contact,next_date=excluded.next_date,notes=excluded.notes,updated=excluded.updated''', fields)
                relation_id = db.execute('SELECT id FROM relations WHERE account=? AND fund=? AND holder=?', fields[:3]).fetchone()['id']
                link_market_relation(db, user['id'], relation_id, fields[3], fields[4])
                db.execute('''INSERT INTO terms VALUES (?,?,?,?,?) ON CONFLICT(relation) DO UPDATE SET
                    amount=excluded.amount,duration=excluded.duration,rate=excluded.rate,rebate=excluded.rebate''',
                    (relation_id, term(data, 'amount', 1e9), term(data, 'duration', 36500, True),
                     term(data, 'rate', 1000), term(data, 'rebate', 1e9)))
            elif route == 'activities':
                relation = data.get('relation')
                if type(relation) is not int or not db.execute('SELECT 1 FROM relations WHERE id=? AND account=?', (relation, user['id'])).fetchone():
                    return reply(404, {'error': 'not_found'})
                channel = field(data, 'channel', 20, True)
                if channel not in CHANNELS:
                    raise ValueError('channel')
                db.execute('INSERT INTO activities(relation,event_date,channel,contact,outcome) VALUES (?,?,?,?,?)',
                           (relation, day(data, 'event_date', True), channel, field(data, 'contact', 500), field(data, 'outcome', 4000, True)))
                db.execute('UPDATE relations SET updated=? WHERE id=? AND account=?', (now, relation, user['id']))
            else:
                return reply(404, {'error': 'not_found'})
            db.commit()
            return reply(200, {'relations': list_relations(db, user['id'])})
    except (ValueError, UnicodeError, OverflowError):
        return reply(400, {'error': 'invalid_request'})
    except sqlite3.IntegrityError:
        return reply(409, {'error': 'duplicate_record'})
    except sqlite3.Error:
        return reply(503, {'error': 'workspace_unavailable'})
