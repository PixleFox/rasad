"""Rasad-owned display overrides. Source data and canonical identities are immutable here."""
from functools import lru_cache
from pathlib import Path
import json
import re

CONFIG = Path(__file__).with_name('fund_display_names.json')
KEY = re.compile(r'^(ins:[0-9]+|reg:[0-9]+|reg-symbol:[0-9]+:[^:]+)$')

@lru_cache(maxsize=8)
def _versioned_overrides(path, size, mtime):
    payload = json.loads(Path(path).read_text(encoding='utf-8'))
    if payload.get('version') != 1 or not isinstance(payload.get('names'), dict):
        raise ValueError('Unsupported Rasad name dictionary')
    validated = {}
    for key, info in payload['names'].items():
        if not KEY.fullmatch(key) or not isinstance(info, dict):
            raise ValueError('Names require a verified identity key')
        name, reg, source = info.get('displayName'), info.get('registration'), info.get('officialSource')
        if not isinstance(name, str) or not 2 <= len(name.strip()) <= 90 or not str(reg).isdigit() or not str(source).startswith('https://'):
            raise ValueError('Display name must specify registration and official provenance')
        validated[key] = (name.strip(), str(reg), info.get('registeredName'))
    return validated

def overrides():
    try:
        status = CONFIG.stat()
    except FileNotFoundError:
        return {}
    return _versioned_overrides(str(CONFIG), status.st_size, status.st_mtime_ns)

def with_display_name(item, fund_id):
    row = dict(item)
    record = overrides().get(fund_id)
    if not record or str(row.get('regNo') or '') != record[1]:
        return row
    label, _, registered = record
    if registered:
        row['_rasadRegisteredName'] = registered
    elif row.get('name') and row['name'] != label:
        row.setdefault('_rasadRegisteredName', row['name'])
    row['name'] = label
    return row

