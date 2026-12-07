"""Small HTTP transfer helpers; do not cache private account responses."""
import gzip
import hashlib
import json


def read_json_response(response):
    body = response.read()
    if response.headers.get('Content-Encoding', '').lower() == 'gzip':
        body = gzip.decompress(body)
    return json.loads(body.decode('utf-8'))


def prepare_json(body, accept_encoding='', if_none_match='', conditional=False):
    etag = 'W/"' + hashlib.sha256(body).hexdigest()[:32] + '"'
    headers = {'Vary': 'Accept-Encoding'}
    if conditional:
        headers['ETag'] = etag
        tags = [tag.strip().removeprefix('W/') for tag in if_none_match.split(',')]
        if '*' in tags or etag.removeprefix('W/') in tags:
            return 304, b'', headers
    encodings = {}
    for token in accept_encoding.lower().split(','):
        parts = token.strip().split(';')
        quality = 1.0
        for option in parts[1:]:
            if option.strip().startswith('q='):
                try:
                    quality = float(option.strip()[2:])
                except ValueError:
                    quality = 0
        encodings[parts[0]] = quality
    if len(body) >= 1024 and encodings.get('gzip', encodings.get('*', 0)) > 0:
        compressed = gzip.compress(body, compresslevel=5, mtime=0)
        if len(compressed) < len(body):
            headers['Content-Encoding'] = 'gzip'
            body = compressed
    return 200, body, headers
