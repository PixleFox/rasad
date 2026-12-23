#!/usr/bin/env python3
"""Codal gold-fund portfolio downloader and resilient XLSX extractor.

The module deliberately uses only Python's standard library so it can run in
the existing Rasad server environment.  It never treats a missing report or an
unrecognised workbook as a zero holding; callers receive an explicit review
status instead.
"""

from __future__ import annotations

import csv
import hashlib
import html
import json
import os
import random
import re
import ssl
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass
from datetime import datetime, timezone
from itertools import combinations
from pathlib import Path, PurePosixPath
from typing import Any, Iterable
from xml.etree import ElementTree as ET


CODAL_SEARCH_URL = 'https://search.codal.ir/api/search/v2/q'
CODAL_BASE_URL = 'https://codal.ir'
USER_AGENT = 'Mozilla/5.0 (Rasad gold portfolio collector)'
# Codal's public endpoints currently expose a certificate chain that Python's
# default CA bundle rejects in the Rasad runtime.  The same compatibility
# choice is already used by the Fipiran collector.  Source URLs and SHA-256
# hashes are retained so every downloaded public attachment remains auditable.
SSL_CONTEXT = ssl._create_unverified_context()
PERSIAN_DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')
XML_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
INCOME_SHEET_PATTERN = re.compile(r'درآمد|فروش|تغییر قیمت|سود|معاملات|مشتقه|اختیار')
DERIVATIVE_PATTERN = re.compile(r'اختیار|قرارداد|آتی|فیوچر|سررسید|قیمت اعمال')
REQUEST_MIN_INTERVAL = float(os.getenv('CODAL_REQUEST_MIN_INTERVAL', '3.0'))
REQUEST_JITTER = float(os.getenv('CODAL_REQUEST_JITTER', '1.5'))
REQUEST_LIMIT = int(os.getenv('CODAL_REQUEST_LIMIT', '120'))
BLOCK_COOLDOWN_SECONDS = int(os.getenv('CODAL_BLOCK_COOLDOWN', '900'))
_request_lock = threading.Lock()
_last_request_at = 0.0
_request_count = 0
_blocked_until = 0.0


class CodalPortfolioError(RuntimeError):
    """Expected failure that must remain visible in the monthly review list."""


def normalize_text(value: Any) -> str:
    text = str(value or '').translate(PERSIAN_DIGITS)
    text = (
        text.replace('ي', 'ی')
        .replace('ى', 'ی')
        .replace('ك', 'ک')
        .replace('\u200c', ' ')
        .replace('\u200f', ' ')
        .replace('\u202a', ' ')
        .replace('\u202b', ' ')
        .replace('\u202c', ' ')
        .replace('\xa0', ' ')
        .replace('٪', '%')
    )
    return re.sub(r'\s+', ' ', text).strip()


def safe_filename(value: Any, fallback: str = 'fund') -> str:
    cleaned = normalize_text(value).replace('/', '-').replace('\\', '-')
    cleaned = re.sub(r'[^0-9A-Za-zآ-ی._ -]+', '-', cleaned)
    cleaned = re.sub(r'[- ]+', '-', cleaned).strip('-._')
    return cleaned or fallback


def _request_bytes(url: str, attempts: int = 3, timeout: int = 30) -> tuple[bytes, Any]:
    global _last_request_at, _request_count, _blocked_until
    last_error = None
    for attempt in range(attempts):
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': USER_AGENT,
                'Accept': 'application/json,text/html,application/xhtml+xml,*/*',
                'Referer': 'https://codal.ir/',
            },
        )
        try:
            with _request_lock:
                now = time.monotonic()
                if now < _blocked_until:
                    raise CodalPortfolioError('مدار محافظ کدال فعال است؛ اجرای زنده تا پایان زمان انتظار متوقف شد')
                if _request_count >= REQUEST_LIMIT:
                    raise CodalPortfolioError(f'سقف ایمن {REQUEST_LIMIT} درخواست کدال در این اجرا پر شد')
                remaining = REQUEST_MIN_INTERVAL + random.uniform(0, REQUEST_JITTER) - (now - _last_request_at)
                if remaining > 0:
                    time.sleep(remaining)
                _last_request_at = time.monotonic()
                _request_count += 1
            with urllib.request.urlopen(request, timeout=timeout, context=SSL_CONTEXT) as response:
                return response.read(), response.headers
        except Exception as error:  # pragma: no cover - exact network exception varies
            last_error = error
            status_code = getattr(error, 'code', None)
            if status_code in {403, 429}:
                with _request_lock:
                    _blocked_until = time.monotonic() + BLOCK_COOLDOWN_SECONDS
                raise CodalPortfolioError(
                    f'کدال پاسخ {status_code} داد؛ برای جلوگیری از مسدودی همه درخواست‌های این اجرا متوقف شد'
                ) from error
            if isinstance(error, CodalPortfolioError):
                raise
            if attempt + 1 < attempts:
                time.sleep(3 * (2 ** attempt) + random.uniform(0, 2))
    raise CodalPortfolioError(f'خطا در دریافت {url}: {last_error}')


def _request_json(url: str) -> dict[str, Any]:
    raw, _ = _request_bytes(url)
    try:
        return json.loads(raw.decode('utf-8-sig'))
    except Exception as error:
        raise CodalPortfolioError(f'پاسخ JSON نامعتبر از کدال: {error}') from error


def report_search_window(end_date: str) -> tuple[str, str]:
    match = re.fullmatch(r'(\d{4})/(\d{1,2})/(\d{1,2})', normalize_text(end_date))
    if not match:
        raise ValueError('تاریخ پایان باید مانند 1405/04/31 باشد')
    year, month, _ = map(int, match.groups())
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    next_month_last_day = 31 if next_month <= 6 else 30
    return f'{year:04d}/{month:02d}/01', f'{next_year:04d}/{next_month:02d}/{next_month_last_day:02d}'


def search_reports(
    search_term: str,
    end_date: str,
    max_pages: int = 3,
    cache_dir: Path | None = None,
    refresh_cache: bool = False,
) -> list[dict[str, Any]]:
    from_date, to_date = report_search_window(end_date)
    reports: list[dict[str, Any]] = []
    for page_number in range(1, max_pages + 1):
        query = urllib.parse.urlencode({
            'PageNumber': page_number,
            'Symbol': search_term,
            'FromDate': from_date,
            'ToDate': to_date,
        })
        cache_path = None
        if cache_dir is not None:
            cache_dir.mkdir(parents=True, exist_ok=True)
            key = hashlib.sha256(f'{search_term}|{from_date}|{to_date}|{page_number}'.encode()).hexdigest()[:20]
            cache_path = cache_dir / f'{key}.json'
        if cache_path is not None and cache_path.exists() and not refresh_cache:
            payload = json.loads(cache_path.read_text(encoding='utf-8'))
        else:
            payload = _request_json(f'{CODAL_SEARCH_URL}?{query}')
            if cache_path is not None:
                cache_path.write_text(json.dumps(payload, ensure_ascii=False), encoding='utf-8')
        if payload.get('IsAttacker'):
            raise CodalPortfolioError('کدال درخواست را به‌عنوان ترافیک غیرعادی رد کرد')
        reports.extend(payload.get('Letters') or [])
        total_pages = int(payload.get('Page') or 1)
        if page_number >= total_pages:
            break
    return reports


def select_portfolio_report(
    reports: Iterable[dict[str, Any]],
    end_date: str,
    expected_symbol: str | None = None,
    allow_search_name: bool = False,
    company_contains: str | None = None,
) -> dict[str, Any] | None:
    target_date = normalize_text(end_date)
    expected = normalize_text(expected_symbol)
    company_token = normalize_text(company_contains)
    candidates = []
    for report in reports:
        title = normalize_text(report.get('Title'))
        if 'صورت وضعیت پورتفوی صندوق سرمایه گذاری' not in title:
            continue
        if target_date not in title:
            continue
        if expected:
            reported_symbol = normalize_text(report.get('Symbol'))
            company_name = normalize_text(report.get('CompanyName'))
            if reported_symbol != expected and not (allow_search_name and expected in company_name):
                continue
        if company_token and company_token not in normalize_text(report.get('CompanyName')):
            continue
        if not report.get('AttachmentUrl'):
            continue
        candidates.append(report)
    if not candidates:
        return None
    return max(
        candidates,
        key=lambda item: (
            normalize_text(item.get('PublishDateTime')),
            int(item.get('TracingNo') or 0),
        ),
    )


def extract_report_end_date(title: Any) -> str | None:
    text = normalize_text(title)
    match = re.search(r'منتهی به\s*(\d{4})/(\d{1,2})/(\d{1,2})', text)
    if not match:
        return None
    year, month, day = map(int, match.groups())
    return f'{year:04d}/{month:02d}/{day:02d}'


def select_nearest_portfolio_report(
    reports: Iterable[dict[str, Any]],
    end_date: str,
    expected_symbol: str | None = None,
    allow_search_name: bool = False,
    company_contains: str | None = None,
) -> dict[str, Any] | None:
    target = tuple(map(int, normalize_text(end_date).split('/')))
    expected = normalize_text(expected_symbol)
    company_token = normalize_text(company_contains)
    candidates = []
    for report in reports:
        title = normalize_text(report.get('Title'))
        if 'صورت وضعیت پورتفوی صندوق سرمایه گذاری' not in title:
            continue
        actual_date = extract_report_end_date(title)
        if not actual_date or tuple(map(int, actual_date.split('/'))) > target:
            continue
        reported_symbol = normalize_text(report.get('Symbol'))
        company_name = normalize_text(report.get('CompanyName'))
        if expected and reported_symbol != expected and not (allow_search_name and expected in company_name):
            continue
        if company_token and company_token not in company_name:
            continue
        if not report.get('AttachmentUrl'):
            continue
        candidates.append((actual_date, report))
    if not candidates:
        return None
    _, selected = max(
        candidates,
        key=lambda pair: (
            tuple(map(int, pair[0].split('/'))),
            normalize_text(pair[1].get('PublishDateTime')),
            int(pair[1].get('TracingNo') or 0),
        ),
    )
    return selected


def select_latest_published_portfolio_report(
    reports: Iterable[dict[str, Any]],
    expected_symbol: str | None = None,
    allow_search_name: bool = False,
    company_contains: str | None = None,
    published_not_before: str | None = None,
) -> dict[str, Any] | None:
    """Opt-in fallback for Codal letters whose title contains a wrong date."""
    expected = normalize_text(expected_symbol)
    company_token = normalize_text(company_contains)
    minimum_publish_date = normalize_text(published_not_before)
    candidates = []
    for report in reports:
        title = normalize_text(report.get('Title'))
        if 'صورت وضعیت پورتفوی صندوق سرمایه گذاری' not in title:
            continue
        reported_symbol = normalize_text(report.get('Symbol'))
        company_name = normalize_text(report.get('CompanyName'))
        if expected and reported_symbol != expected and not (allow_search_name and expected in company_name):
            continue
        if company_token and company_token not in company_name:
            continue
        publish_date = normalize_text(report.get('PublishDateTime'))[:10]
        if minimum_publish_date and publish_date < minimum_publish_date:
            continue
        if report.get('AttachmentUrl'):
            candidates.append(report)
    if not candidates:
        return None
    return max(
        candidates,
        key=lambda item: (
            normalize_text(item.get('PublishDateTime')),
            int(item.get('TracingNo') or 0),
        ),
    )


def extract_excel_download_url(
    attachment_html: str,
    preferred_label: str | None = None,
    require_preferred: bool = False,
    attachment_index: int = 0,
    require_unique: bool = False,
) -> str:
    rows = re.findall(r'<tr\b[^>]*>.*?</tr>', attachment_html, flags=re.I | re.S)
    excel_rows = [row for row in rows if re.search(r'(?:xls|xlsx)\.gif', row, flags=re.I)]
    preferred = normalize_text(preferred_label)
    ordered_rows = list(excel_rows if require_unique else (excel_rows or rows))
    if preferred:
        preferred_rows = [
            row for row in ordered_rows
            if preferred in normalize_text(re.sub(r'<[^>]+>', ' ', html.unescape(row)))
        ]
        if require_preferred and not preferred_rows:
            raise CodalPortfolioError(f'پیوست Excel با برچسب «{preferred_label}» پیدا نشد')
        ordered_rows = preferred_rows if require_preferred else preferred_rows + [row for row in ordered_rows if row not in preferred_rows]
    matched_urls = []
    for row in ordered_rows:
        match = re.search(r"window\.open\(&#39;([^']+?)&#39;\)", row, flags=re.I)
        if not match:
            match = re.search(r"window\.open\(['\"]([^'\"]+)['\"]\)", html.unescape(row), flags=re.I)
        if match:
            relative = html.unescape(match.group(1))
            matched_urls.append(urllib.parse.urljoin(f'{CODAL_BASE_URL}/Reports/', relative))
    if require_unique:
        matched_urls = list(dict.fromkeys(matched_urls))
        if not preferred or not require_preferred or attachment_index != 0 or len(matched_urls) != 1:
            raise CodalPortfolioError(f'هویت پیوست Excel برای «{preferred_label}» یکتا و قابل تأیید نیست')
        return matched_urls[0]
    if matched_urls:
        return matched_urls[min(max(0, int(attachment_index)), len(matched_urls) - 1)]
    raise CodalPortfolioError('فایل Excel در صفحه پیوست کدال پیدا نشد')


def download_report_workbook(
    report: dict[str, Any],
    destination: Path,
    preferred_label: str | None = None,
    require_preferred: bool = False,
    attachment_index: int = 0,
    require_unique: bool = False,
) -> dict[str, Any]:
    attachment_page_url = urllib.parse.urljoin(CODAL_BASE_URL, report['AttachmentUrl'])
    raw_html, _ = _request_bytes(attachment_page_url)
    download_url = extract_excel_download_url(
        raw_html.decode('utf-8', errors='replace'),
        preferred_label=preferred_label,
        require_preferred=require_preferred,
        attachment_index=attachment_index,
        require_unique=require_unique,
    )
    workbook_bytes, headers = _request_bytes(download_url)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(workbook_bytes)
    if not zipfile.is_zipfile(destination):
        destination.unlink(missing_ok=True)
        raise CodalPortfolioError('پیوست دانلودشده یک فایل XLSX معتبر نیست')
    return {
        'attachmentPageUrl': attachment_page_url,
        'downloadUrl': download_url,
        'contentDisposition': headers.get('Content-Disposition', ''),
        'sha256': hashlib.sha256(workbook_bytes).hexdigest(),
        'sizeBytes': len(workbook_bytes),
    }


def column_index(cell_reference: str) -> int:
    letters = re.match(r'[A-Za-z]+', cell_reference or '')
    if not letters:
        return 0
    result = 0
    for char in letters.group(0).upper():
        result = result * 26 + ord(char) - ord('A') + 1
    return result - 1


def column_name(index: int) -> str:
    name = ''
    current = index + 1
    while current:
        current, remainder = divmod(current - 1, 26)
        name = chr(ord('A') + remainder) + name
    return name


def _shared_strings(archive: zipfile.ZipFile) -> list[str]:
    if 'xl/sharedStrings.xml' not in archive.namelist():
        return []
    root = ET.fromstring(archive.read('xl/sharedStrings.xml'))
    values = []
    for item in root.findall(f'{{{XML_NS}}}si'):
        values.append(''.join(node.text or '' for node in item.iter(f'{{{XML_NS}}}t')))
    return values


def _sheet_paths(archive: zipfile.ZipFile) -> list[tuple[str, str]]:
    workbook = ET.fromstring(archive.read('xl/workbook.xml'))
    relationships = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
    targets = {
        rel.attrib['Id']: rel.attrib['Target']
        for rel in relationships.findall(f'{{{PKG_REL_NS}}}Relationship')
    }
    sheets = []
    for sheet in workbook.find(f'{{{XML_NS}}}sheets') or []:
        relationship_id = sheet.attrib.get(f'{{{REL_NS}}}id')
        target = targets.get(relationship_id, '')
        path = str(PurePosixPath('xl') / target).replace('xl/../', '')
        if path in archive.namelist():
            sheets.append((sheet.attrib.get('name', ''), path))
    return sheets


def _cell_value(cell: ET.Element, shared_strings: list[str]) -> Any:
    cell_type = cell.attrib.get('t')
    if cell_type == 'inlineStr':
        return ''.join(node.text or '' for node in cell.iter(f'{{{XML_NS}}}t'))
    value_node = cell.find(f'{{{XML_NS}}}v')
    if value_node is None:
        return None
    raw = value_node.text or ''
    if cell_type == 's':
        try:
            return shared_strings[int(raw)]
        except (ValueError, IndexError):
            return raw
    if cell_type in {'str', 'e'}:
        return raw
    if cell_type == 'b':
        return raw == '1'
    try:
        number = float(raw)
        return int(number) if number.is_integer() else number
    except ValueError:
        return raw


def read_xlsx(path: Path) -> list[dict[str, Any]]:
    if not zipfile.is_zipfile(path):
        raise CodalPortfolioError(f'فایل {path.name} از نوع XLSX معتبر نیست')
    sheets = []
    with zipfile.ZipFile(path) as archive:
        shared_strings = _shared_strings(archive)
        for sheet_name, sheet_path in _sheet_paths(archive):
            root = ET.fromstring(archive.read(sheet_path))
            cells: dict[tuple[int, int], Any] = {}
            max_row = -1
            max_col = -1
            for row in root.iter(f'{{{XML_NS}}}row'):
                row_index = int(row.attrib.get('r', '1')) - 1
                for cell in row.findall(f'{{{XML_NS}}}c'):
                    col_index = column_index(cell.attrib.get('r', 'A1'))
                    value = _cell_value(cell, shared_strings)
                    cells[(row_index, col_index)] = value
                    max_row = max(max_row, row_index)
                    max_col = max(max_col, col_index)
            matrix = [[None] * (max_col + 1) for _ in range(max_row + 1)]
            for (row_index, col_index), value in cells.items():
                matrix[row_index][col_index] = value
            sheets.append({'name': sheet_name, 'rows': matrix})
    return sheets


def classify_asset(label: Any) -> str | None:
    text = normalize_text(label).lower()
    if not text:
        return None
    if DERIVATIVE_PATTERN.search(text):
        return 'derivative'
    if 'نقره' in text or 'silverbar' in text:
        return 'silver_bar'
    if 'goldcoin' in text or 'سکه' in text:
        return 'gold_coin'
    if 'goldbar' in text or 'cd1g0b0001' in text or ('شمش' in text and 'طلا' in text):
        return 'gold_bar'
    return None


def _as_number(value: Any) -> float | int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return value
    text = normalize_text(value).replace(',', '').replace('،', '')
    try:
        number = float(text)
        return int(number) if number.is_integer() else number
    except ValueError:
        return None


def _header_columns(rows: list[list[Any]], asset_row: int) -> dict[str, int | None]:
    # Some funds list dozens of ordinary equity rows before the GoldBar row,
    # while keeping one shared multi-row header at the top of the table.
    start = max(0, asset_row - 60)
    window = rows[start:asset_row]
    occurrences: dict[str, list[int]] = {
        'count': [],
        'price': [],
        'cost': [],
        'marketValue': [],
        'assetPct': [],
    }
    for row in window:
        for col, value in enumerate(row):
            text = normalize_text(value)
            if text == 'تعداد':
                occurrences['count'].append(col)
            if 'قیمت بازار' in text:
                occurrences['price'].append(col)
            if 'بهای تمام شده' in text:
                occurrences['cost'].append(col)
            if 'خالص ارزش فروش' in text:
                occurrences['marketValue'].append(col)
            if (
                'درصد به کل دارایی' in text
                or 'نسبت به کل دارایی' in text
                or 'درصد از کل سرمایه گذار' in text
            ):
                occurrences['assetPct'].append(col)
    return {key: max(values) if values else None for key, values in occurrences.items()}


def _sheet_score(sheet_name: str, rows: list[list[Any]]) -> int:
    all_text = ' '.join(normalize_text(value) for row in rows for value in row if value is not None)
    score = 0
    if (
        'درصد به کل دارایی' in all_text
        or 'نسبت به کل دارایی' in all_text
        or 'درصد از کل سرمایه گذار' in all_text
    ):
        score += 8
    if 'خالص ارزش فروش' in all_text:
        score += 5
    if 'تغییرات طی دوره' in all_text:
        score += 3
    if 'تعداد' in all_text:
        score += 1
    if INCOME_SHEET_PATTERN.search(normalize_text(sheet_name)):
        score -= 20
    return score


def _row_value(row: list[Any], col: int | None) -> Any:
    return row[col] if col is not None and col < len(row) else None


def _asset_pct_raw(value: Any) -> float | int | None:
    raw = _as_number(value)
    return raw


def _normalize_asset_percentages(asset_rows: list[dict[str, Any]]) -> None:
    """Normalize one sheet consistently, never cell-by-cell.

    Codal workbooks use two conventions: some sheets store 99% as 0.99,
    while others store it as 99.  Values below one can therefore mean either
    a fraction or a legitimately small percentage.  The presence of any
    percentage above 1.5 in the same sheet identifies the latter convention.
    """
    raw_values = [
        row['assetPctRaw'] for row in asset_rows
        if isinstance(row.get('assetPctRaw'), (int, float))
    ]
    multiplier = 1 if raw_values and max(abs(value) for value in raw_values) > 1.5 else 100
    for row in asset_rows:
        raw = row.get('assetPctRaw')
        row['assetPct'] = raw * multiplier if isinstance(raw, (int, float)) else None


def extract_portfolio(path: Path, target_asset: str = 'gold') -> dict[str, Any]:
    target_types = ('silver_bar',) if target_asset == 'silver' else ('gold_bar', 'gold_coin')
    sheets = read_xlsx(path)
    sheet_candidates = []
    for sheet in sheets:
        rows = sheet['rows']
        score = _sheet_score(sheet['name'], rows)
        asset_rows = []
        for row_index, row in enumerate(rows):
            for label_col, label in enumerate(row):
                asset_type = classify_asset(label)
                if asset_type is None:
                    continue
                headers = _header_columns(rows, row_index)
                count = _as_number(_row_value(row, headers['count']))
                if headers['count'] is None or count is None:
                    continue
                asset_pct_raw = _asset_pct_raw(_row_value(row, headers['assetPct']))
                asset_rows.append({
                    'assetType': asset_type,
                    'label': normalize_text(label),
                    'sheetName': sheet['name'],
                    'cell': f'{column_name(label_col)}{row_index + 1}',
                    'count': count,
                    'marketPrice': _as_number(_row_value(row, headers['price'])),
                    'cost': _as_number(_row_value(row, headers['cost'])),
                    'marketValue': _as_number(_row_value(row, headers['marketValue'])),
                    'assetPctRaw': asset_pct_raw,
                    'assetPct': None,
                    'columns': headers,
                })
                break
        if asset_rows:
            _normalize_asset_percentages(asset_rows)
            sheet_candidates.append({'name': sheet['name'], 'score': score, 'assetRows': asset_rows})

    if not sheet_candidates:
        return {
            'status': 'review',
            'statusDetail': 'جدول معتبر دارایی‌های شمش/سکه در فایل پیدا نشد',
            'sheetName': None,
            'assetRows': [],
        }

    best_score = max(candidate['score'] for candidate in sheet_candidates)
    best = [candidate for candidate in sheet_candidates if candidate['score'] == best_score]
    warnings = []
    # Multi-asset funds may split current holdings across sheets, while other
    # workbooks repeat the same portfolio in alternative layouts.  Evaluate
    # every sheet subset and keep the most complete combination whose direct
    # gold allocation is still a valid portfolio (<= 100%).
    valid_combinations = []
    for subset_size in range(1, len(best) + 1):
        for subset in combinations(best, subset_size):
            merged_rows = []
            seen_rows = set()
            for candidate in subset:
                for row in candidate['assetRows']:
                    key = (
                        row['assetType'], normalize_text(row['label']), row.get('count'),
                        row.get('marketValue'), row.get('assetPct'),
                    )
                    if key in seen_rows:
                        continue
                    seen_rows.add(key)
                    merged_rows.append(row)
            pct_values = [
                row['assetPct'] for row in merged_rows
                if row['assetType'] in target_types
                and isinstance(row.get('assetPct'), (int, float))
            ]
            direct_gold_pct = sum(pct_values)
            invalid_pct = any(not 0 <= value <= 100.5 for value in pct_values)
            if not invalid_pct and direct_gold_pct <= 100.5:
                valid_combinations.append((direct_gold_pct, len(merged_rows), subset, merged_rows))

    if valid_combinations:
        _, _, chosen, asset_rows = max(valid_combinations, key=lambda item: (item[0], item[1]))
    else:
        chosen = (best[0],)
        asset_rows = best[0]['assetRows']
    chosen_name = ' + '.join(candidate['name'] for candidate in chosen)
    summaries = {}
    for asset_type in ('gold_bar', 'gold_coin', 'silver_bar', 'derivative'):
        matching = [row for row in asset_rows if row['assetType'] == asset_type]
        if not matching:
            summaries[asset_type] = {'rowFound': False, 'count': None, 'marketValue': None, 'assetPct': None}
            continue
        counts = [row['count'] for row in matching]
        market_values = [row['marketValue'] for row in matching if row['marketValue'] is not None]
        asset_percentages = [row['assetPct'] for row in matching if row['assetPct'] is not None]
        prices = {row['marketPrice'] for row in matching if row['marketPrice'] is not None}
        summaries[asset_type] = {
            'rowFound': True,
            'count': sum(counts),
            'marketPrice': next(iter(prices)) if len(prices) == 1 else None,
            'marketValue': sum(market_values) if market_values else None,
            'assetPct': sum(asset_percentages) if asset_percentages else None,
            'rows': matching,
        }

    target_summaries = [summaries[asset_type] for asset_type in target_types]
    direct_asset_found = any(item['rowFound'] for item in target_summaries)
    direct_asset_pct_found = any(isinstance(item['assetPct'], (int, float)) for item in target_summaries)
    direct_asset_pct = sum(
        item['assetPct'] for item in target_summaries
        if isinstance(item['assetPct'], (int, float))
    )
    invalid_percentages = [
        row for row in asset_rows
        if isinstance(row.get('assetPct'), (int, float)) and not 0 <= row['assetPct'] <= 100.5
    ]
    if invalid_percentages or direct_asset_pct > 100.5:
        asset_label = 'شمش نقره' if target_asset == 'silver' else 'شمش و سکه طلا'
        warnings.append(f'جمع یا واحد درصد دارایی نامعتبر است: {asset_label} {direct_asset_pct:.2f}٪')
        for item in target_summaries:
            item['assetPct'] = None
    if direct_asset_found and not direct_asset_pct_found:
        warnings.append(f"ردیف {'نقره' if target_asset == 'silver' else 'طلا'} پیدا شد اما ستون درصد پرتفوی قابل تشخیص نبود")
    status = 'ok' if direct_asset_found and direct_asset_pct_found and not warnings else 'review'
    status_detail = 'استخراج شد' if status == 'ok' else '؛ '.join(
        warnings or [f"دارایی مستقیم {'نقره' if target_asset == 'silver' else 'طلا'} پیدا نشد"]
    )
    return {
        'status': status,
        'statusDetail': status_detail,
        'sheetName': chosen_name,
        'sheetScore': best_score,
        'assetRows': asset_rows,
        'goldBar': summaries['gold_bar'],
        'goldCoin': summaries['gold_coin'],
        'silverBar': summaries['silver_bar'],
        'derivative': summaries['derivative'],
        'warnings': warnings,
    }


def flatten_result(result: dict[str, Any]) -> dict[str, Any]:
    extracted = result.get('extracted') or {}
    gold_bar = extracted.get('goldBar') or {}
    gold_coin = extracted.get('goldCoin') or {}
    silver = extracted.get('silverBar') or {}
    derivative = extracted.get('derivative') or {}
    bar_count = gold_bar.get('count')
    return {
        'fundId': result.get('fundId'),
        'symbol': result.get('symbol'),
        'fundName': result.get('fundName'),
        'requestedReportEndDate': result.get('requestedReportEndDate'),
        'reportEndDate': result.get('reportEndDate'),
        'isDateFallback': result.get('isDateFallback', False),
        'status': result.get('status'),
        'statusDetail': result.get('statusDetail'),
        'codalSymbol': result.get('codalSymbol'),
        'tracingNo': result.get('tracingNo'),
        'publishDateTime': result.get('publishDateTime'),
        'sheetName': extracted.get('sheetName'),
        'goldBarRowFound': gold_bar.get('rowFound', False),
        'goldBarCertificateCount': bar_count,
        'goldBarGrams': bar_count / 10 if isinstance(bar_count, (int, float)) else None,
        'goldBarMarketPrice': gold_bar.get('marketPrice'),
        'goldBarMarketValue': gold_bar.get('marketValue'),
        'goldBarAssetPct': gold_bar.get('assetPct'),
        'goldCoinRowFound': gold_coin.get('rowFound', False),
        'goldCoinCertificateCount': gold_coin.get('count'),
        'goldCoinMarketPrice': gold_coin.get('marketPrice'),
        'goldCoinMarketValue': gold_coin.get('marketValue'),
        'goldCoinAssetPct': gold_coin.get('assetPct'),
        'silverRowFound': silver.get('rowFound', False),
        'silverBarCertificateCount': silver.get('count'),
        'silverBarMarketPrice': silver.get('marketPrice'),
        'silverBarMarketValue': silver.get('marketValue'),
        'silverBarAssetPct': silver.get('assetPct'),
        'derivativeRowFound': derivative.get('rowFound', False),
        'sourceUrl': result.get('sourceUrl'),
        'attachmentPageUrl': result.get('attachmentPageUrl'),
        'downloadUrl': result.get('downloadUrl'),
        'rawFile': result.get('rawFile'),
        'sha256': result.get('sha256'),
    }


def validate_fund_workbook(fund: dict[str, Any], extracted: dict[str, Any]) -> dict[str, Any]:
    minimum = fund.get('minSilverAssetPct')
    if minimum is not None and extracted.get('status') == 'ok':
        pct = (extracted.get('silverBar') or {}).get('assetPct')
        if not isinstance(pct, (int, float)) or pct < minimum:
            return {**extracted, 'status': 'review', 'statusDetail': 'پیوست پورتفوی کلاس نقره تأیید نشد'}
    return extracted


def collect_fund(
    fund: dict[str, Any],
    end_date: str,
    raw_dir: Path,
    search_cache_dir: Path | None = None,
    refresh_search_cache: bool = False,
    allow_date_fallback: bool = True,
) -> dict[str, Any]:
    symbol = normalize_text(fund.get('symbol'))
    fund_name = normalize_text(fund.get('name'))
    configured_terms = fund.get('codalSearchTerms') or [fund.get('codalSearch') or symbol or fund_name]
    search_terms = [normalize_text(term) for term in configured_terms if normalize_text(term)]
    search_term = search_terms[0] if search_terms else ''
    result = {
        'fundId': str(fund.get('id') or ''),
        'symbol': symbol,
        'fundName': fund_name,
        'requestedReportEndDate': normalize_text(end_date),
        'reportEndDate': None,
        'isDateFallback': False,
        'searchTerm': search_term,
        'status': 'review',
        'statusDetail': '',
    }
    if not search_term:
        result['statusDetail'] = 'عبارت جست‌وجوی کدال تعریف نشده است'
        return result
    try:
        report = None
        reports = []
        used_search_term = search_term
        title_date_overridden = False
        expected_symbol = normalize_text(fund.get('codalSymbol') or symbol)
        for candidate_term in search_terms:
            reports = search_reports(
                candidate_term,
                end_date,
                cache_dir=search_cache_dir,
                refresh_cache=refresh_search_cache,
            )
            candidate_expected = expected_symbol or candidate_term
            allow_company = bool(fund.get('allowCompanyNameMatch')) or not bool(symbol)
            report = select_portfolio_report(
                reports,
                end_date,
                expected_symbol=candidate_expected,
                allow_search_name=allow_company,
                company_contains=fund.get('codalCompanyContains'),
            )
            if report is None and fund.get('allowTitleDateMismatch'):
                _, publication_month_end = report_search_window(end_date)
                publication_month_start = f"{publication_month_end.rsplit('/', 1)[0]}/01"
                report = select_latest_published_portfolio_report(
                    reports,
                    expected_symbol=candidate_expected,
                    allow_search_name=allow_company,
                    company_contains=fund.get('codalCompanyContains'),
                    published_not_before=publication_month_start,
                )
                title_date_overridden = report is not None
            if report is None and (allow_date_fallback or fund.get('allowInMonthReport')):
                report = select_nearest_portfolio_report(
                    reports,
                    end_date,
                    expected_symbol=candidate_expected,
                    allow_search_name=allow_company,
                    company_contains=fund.get('codalCompanyContains'),
                )
                if report is not None and not allow_date_fallback:
                    candidate_date = extract_report_end_date(report.get('Title'))
                    if not candidate_date or candidate_date[:7] != normalize_text(end_date)[:7]:
                        report = None
            if report is not None:
                used_search_term = candidate_term
                break
        if report is None:
            result['statusDetail'] = 'گزارش این ماه یا گزارش قدیمی‌تر قابل‌استفاده در کدال پیدا نشد'
            return result
        actual_end_date = (
            normalize_text(end_date)
            if title_date_overridden
            else extract_report_end_date(report.get('Title')) or normalize_text(end_date)
        )
        is_fallback = actual_end_date != normalize_text(end_date)
        codal_symbol = normalize_text(report.get('Symbol'))
        raw_name = f"{safe_filename(fund.get('id'))}_{safe_filename(symbol or fund_name or codal_symbol)}_{safe_filename(actual_end_date)}.xlsx"
        raw_path = raw_dir / raw_name
        download = download_report_workbook(
            report,
            raw_path,
            preferred_label=fund.get('attachmentLabel') or symbol or codal_symbol,
            require_preferred=bool(fund.get('requireAttachmentLabel')),
            attachment_index=int(fund.get('attachmentIndex') or 0),
            require_unique=bool(fund.get('requireUniqueAttachment')),
        )
        extracted = validate_fund_workbook(fund, extract_portfolio(raw_path, fund.get('assetKind') or 'gold'))
        result.update({
            'status': extracted['status'],
            'statusDetail': (
                f'استخراج شد؛ تاریخ عنوان نامه کدال اشتباه بود و تاریخ پیوست {actual_end_date} استفاده شد'
                if extracted['status'] == 'ok' and title_date_overridden
                else f'استخراج شد؛ نزدیک‌ترین گزارش مربوط به {actual_end_date} است'
                if extracted['status'] == 'ok' and is_fallback
                else extracted['statusDetail']
            ),
            'reportEndDate': actual_end_date,
            'isDateFallback': is_fallback,
            'codalSymbol': codal_symbol,
            'searchTerm': used_search_term,
            'tracingNo': report.get('TracingNo'),
            'publishDateTime': normalize_text(report.get('PublishDateTime')),
            'reportTitle': normalize_text(report.get('Title')),
            'sourceUrl': urllib.parse.urljoin(CODAL_BASE_URL, report.get('Url') or report.get('AttachmentUrl')),
            'attachmentPageUrl': download['attachmentPageUrl'],
            'downloadUrl': download['downloadUrl'],
            'verifiedAttachmentLabel': normalize_text(fund.get('attachmentLabel')) if fund.get('requireUniqueAttachment') and fund.get('requireAttachmentLabel') else None,
            'rawFile': str(raw_path),
            'sha256': download['sha256'],
            'sizeBytes': download['sizeBytes'],
            'extracted': extracted,
        })
        raw_path.with_suffix('.json').write_text(
            json.dumps(result, ensure_ascii=False, indent=2),
            encoding='utf-8',
        )
        return result
    except Exception as error:
        result['statusDetail'] = str(error)
        return result


def load_cached_fund(fund: dict[str, Any], end_date: str, raw_dir: Path) -> dict[str, Any] | None:
    symbol = normalize_text(fund.get('symbol'))
    fund_name = normalize_text(fund.get('name'))
    cached_symbol_alias = normalize_text(fund.get('cachedSymbolAlias'))
    identity = safe_filename(symbol or fund_name)
    prefix = f"{safe_filename(fund.get('id'))}_{identity}_"
    target = tuple(map(int, normalize_text(end_date).split('/')))
    candidates = []
    direct_paths = list(raw_dir.glob(f'{prefix}*.xlsx'))
    fallback_paths = []
    if not direct_paths:
        for metadata_path in raw_dir.glob(f"{safe_filename(fund.get('id'))}_*.json"):
            try:
                metadata = json.loads(metadata_path.read_text(encoding='utf-8'))
            except Exception:
                continue
            if (
                normalize_text(metadata.get('symbol')) in {symbol, cached_symbol_alias}
                and normalize_text(metadata.get('fundName')) == fund_name
            ):
                fallback_paths.append(metadata_path.with_suffix('.xlsx'))
    for path in direct_paths + fallback_paths:
        match = re.search(r'_(\d{4})-(\d{2})-(\d{2})\.xlsx$', path.name)
        if not match:
            continue
        actual = tuple(map(int, match.groups()))
        if actual <= target and zipfile.is_zipfile(path):
            candidates.append((actual, path))
    if not candidates:
        return None
    actual, raw_path = max(candidates, key=lambda item: item[0])
    metadata_path = raw_path.with_suffix('.json')
    if metadata_path.exists():
        try:
            result = json.loads(metadata_path.read_text(encoding='utf-8'))
        except Exception:
            result = {}
    else:
        result = {}
    extracted = validate_fund_workbook(fund, extract_portfolio(raw_path, fund.get('assetKind') or 'gold'))
    actual_end_date = f'{actual[0]:04d}/{actual[1]:02d}/{actual[2]:02d}'
    is_fallback = actual_end_date != normalize_text(end_date)
    result.update({
        'fundId': str(fund.get('id') or ''),
        'symbol': symbol,
        'fundName': fund_name,
        'requestedReportEndDate': normalize_text(end_date),
        'reportEndDate': actual_end_date,
        'isDateFallback': is_fallback,
        'status': extracted['status'],
        'statusDetail': (
            f'از فایل خام بایگانی‌شده بازخوانی شد؛ تاریخ واقعی {actual_end_date}'
            if is_fallback
            else 'از فایل خام بایگانی‌شده بازخوانی شد'
        ) if extracted['status'] == 'ok' else extracted['statusDetail'],
        'rawFile': str(raw_path),
        'sha256': hashlib.sha256(raw_path.read_bytes()).hexdigest(),
        'sizeBytes': raw_path.stat().st_size,
        'extracted': extracted,
    })
    return result


def write_outputs(results: list[dict[str, Any]], output_dir: Path, end_date: str, prefix: str = 'gold-portfolios') -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    slug = normalize_text(end_date).replace('/', '-')
    json_path = output_dir / f'{prefix}-{slug}.json'
    csv_path = output_dir / f'{prefix}-{slug}.csv'
    payload = {
        'reportEndDate': normalize_text(end_date),
        'generatedAt': datetime.now(timezone.utc).isoformat(),
        'fundCount': len(results),
        'okCount': sum(result.get('status') == 'ok' for result in results),
        'reviewCount': sum(result.get('status') != 'ok' for result in results),
        'results': results,
    }
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    rows = [flatten_result(result) for result in results]
    fieldnames = list(rows[0]) if rows else list(flatten_result({}))
    with csv_path.open('w', encoding='utf-8-sig', newline='') as csv_file:
        writer = csv.DictWriter(csv_file, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return json_path, csv_path
