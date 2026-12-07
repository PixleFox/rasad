"""Rasad-owned manager identities shared with the frontend.

The versioned catalog is the authority for names/approved aliases. Sources
provide observations, not permission to rename managers or merge companies.
Unknown names remain distinct and auditable; never use fuzzy matching.
"""
import json
import re
from pathlib import Path

CATALOG = json.loads(Path(__file__).with_suffix('.json').read_text(encoding='utf-8'))
VERSION = CATALOG['version']
PREFIXES = (
    ('مشاور سرمایه گذاری ', 'مشاور سرمایه‌گذاری'), ('مشاورسرمایه گذاری ', 'مشاور سرمایه‌گذاری'),
    ('سرمایه گذاری ', 'سرمایه‌گذاری'), ('سبدگردانی ', 'سبدگردان'), ('سبد گردان ', 'سبدگردان'),
    ('سبدگردان ', 'سبدگردان'), ('سبدگردن ', 'سبدگردان'), ('کارگزاری ', 'کارگزاری'),
    ('هلدینگ ', 'هلدینگ'), ('گروه مالی ', 'گروه مالی'), ('گروه ', 'گروه'),
    ('تأمین سرمایه ', 'تامین سرمایه'), ('تامین سرمایه ', 'تامین سرمایه'),
)
LEGAL_PREFIX = re.compile(r'^(?:شرکت|مؤسسه|موسسه|نهاد مالی)\s+')
LEGAL_SUFFIX = re.compile(r'\s*(?:\(|\[)?(?:سهامی\s+خاص|سهامی\s+عام|با\s+مسئولیت\s+محدود|مسئولیت\s+محدود)(?:\)|\])?\s*$')


def normalize(value):
    text = re.sub(r'[\u200c-\u200f]', ' ', str(value or '').strip())
    text = text.replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک')
    return re.sub(r'\s+', ' ', re.sub(r'[،,؛;:_–—-]+', ' ', text)).strip()


def split_name(raw):
    name = normalize(raw)
    while LEGAL_PREFIX.match(name):
        name = LEGAL_PREFIX.sub('', name).strip()
    entity_type = ''
    for prefix, kind in PREFIXES:
        if name.startswith(prefix):
            name, entity_type = name[len(prefix):].strip(), kind
            break
    return LEGAL_SUFFIX.sub('', name).strip(), entity_type


def alias_key(raw):
    return re.sub(r'\s+', '', split_name(raw)[0])


INVALID = {normalize(value) for value in CATALOG['invalidNames']}
BY_ID = {}
BY_ALIAS = {}
BY_CORE = {}
AMBIGUOUS_CORES = set()
for record in CATALOG['managers']:
    if record['id'] in BY_ID:
        raise ValueError('duplicate manager id: ' + record['id'])
    BY_ID[record['id']] = record
    for alias in [record['id'], record['core'], record['name'], *record['aliases']]:
        key = re.sub(r'\s+', '', normalize(alias))
        if not key:
            raise ValueError('empty manager alias')
        if key in BY_ALIAS and BY_ALIAS[key]['id'] != record['id']:
            raise ValueError('ambiguous manager alias: ' + alias)
        BY_ALIAS[key] = record
        core_key = alias_key(alias)
        if core_key in BY_CORE and BY_CORE[core_key]['id'] != record['id']:
            AMBIGUOUS_CORES.add(core_key)
        BY_CORE[core_key] = record
for key in AMBIGUOUS_CORES:
    BY_CORE.pop(key, None)


def resolve_manager(raw):
    if normalize(raw) in INVALID:
        return {'id': '', 'core': '', 'name': '', 'entityType': '', 'registered': False}
    core, kind = split_name(raw)
    key = alias_key(raw)
    record = BY_ALIAS.get(re.sub(r'\s+', '', normalize(raw))) or BY_CORE.get(key)
    if record:
        return {**record, 'registered': True}
    return {'id': key, 'core': core, 'name': f'{kind} {core}'.strip(),
            'entityType': kind, 'registered': False}


def manager_identity(raw):
    record = resolve_manager(raw)
    return record['id'], record['core'], record['entityType']


def display_name(core, types):
    record = resolve_manager(core)
    if record['registered']:
        return record['name']
    kinds = sorted(value for value in types if value)
    return f'گروه {core}' if len(kinds) > 1 else f'{kinds[0]} {core}'.strip() if kinds else core


def annotate_manager(item):
    # Preserve the source spelling for diagnostics; never change fund identity
    # or financial fields when canonicalizing the manager.
    raw = item.get('_rasadRawManager', item.get('manager')) or ''
    record = resolve_manager(raw)
    return {**item, 'manager': record['name'], '_rasadRawManager': raw,
            '_rasadManagerId': record['id'] or None,
            '_rasadManagerCatalogVersion': VERSION}


def annotate_payload(payload):
    return {**payload, 'items': [annotate_manager(item) for item in payload.get('items') or []]}
