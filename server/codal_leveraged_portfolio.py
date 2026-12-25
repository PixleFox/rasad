#!/usr/bin/env python3
"""Download Codal leveraged-fund workbooks and extract equity holdings."""

from __future__ import annotations

import csv
import hashlib
import json
import re
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from codal_gold_portfolio import (
    CODAL_BASE_URL,
    DERIVATIVE_PATTERN,
    _as_number,
    column_name,
    download_report_workbook,
    extract_report_end_date,
    normalize_text,
    read_xlsx,
    safe_filename,
    search_reports,
    select_nearest_portfolio_report,
    select_portfolio_report,
)


# A futures contract uses the independent word آتی; آتیه is a company name.
DERIVATIVE_PATTERN = re.compile(r'اختیار|قرارداد|(?<!\w)آتی(?!\w)|فیوچر|سررسید|قیمت اعمال')

PERCENT_HEADER_PATTERN = re.compile(r'درصد.*(?:کل دارایی|خالص ارزش دارایی)|نسبت.*کل دارایی')
NON_HOLDING_PATTERN = re.compile(
    r'^(?:جمع|کل دارایی|توضیح|شرح|سرجمع|نقل\s+(?:به|از)\s+صفحه(?:\s+(?:بعد|قبل))?)'
    r'|ارزش دفتری برابر است'
)


def is_non_holding_label(label: str) -> bool:
    """Return true for totals, notes and workbook page carry-forward rows."""
    return bool(NON_HOLDING_PATTERN.search(normalize_text(label)))


def _header_map(rows: list[list[Any]]) -> tuple[dict[str, int], int]:
    occurrences: dict[str, list[tuple[int, int]]] = {
        'label': [], 'quantity': [], 'marketPrice': [], 'cost': [], 'marketValue': [], 'assetPct': [],
    }
    for row_index, row in enumerate(rows[:20]):
        for col, value in enumerate(row):
            text = normalize_text(value)
            if text in {'شرکت', 'نام شرکت', 'نام سهم'}:
                occurrences['label'].append((row_index, col))
            if text == 'تعداد':
                occurrences['quantity'].append((row_index, col))
            if 'قیمت بازار' in text:
                occurrences['marketPrice'].append((row_index, col))
            if 'بهای تمام شده' in text:
                occurrences['cost'].append((row_index, col))
            if 'خالص ارزش فروش' in text and 'تعدیل' not in text:
                occurrences['marketValue'].append((row_index, col))
            if PERCENT_HEADER_PATTERN.search(text):
                occurrences['assetPct'].append((row_index, col))
    required = ('label', 'quantity', 'marketValue', 'assetPct')
    if any(not occurrences[key] for key in required):
        return {}, -1
    chosen: dict[str, int] = {}
    selected_positions = []
    for key, positions in occurrences.items():
        if not positions:
            continue
        # The last period is always the right-most repeated financial column.
        position = max(positions, key=lambda item: (item[1], item[0]))
        chosen[key] = position[1]
        selected_positions.append(position)
    return chosen, max(row for row, _ in selected_positions)


def _row_value(row: list[Any], col: int | None) -> Any:
    return row[col] if col is not None and col < len(row) else None


def _split_holding_label(label: str) -> tuple[str, str | None]:
    match = re.fullmatch(r'(.+?)\s*\(([^()]{1,24})\)\s*', label)
    if not match:
        return label, None
    company, symbol = normalize_text(match.group(1)), normalize_text(match.group(2))
    return company or label, symbol or None


def _normalize_percentages(rows: list[dict[str, Any]]) -> None:
    raw_values = [row['assetPctRaw'] for row in rows if isinstance(row.get('assetPctRaw'), (int, float))]
    multiplier = 1 if raw_values and max(abs(value) for value in raw_values) > 1.5 else 100
    for row in rows:
        raw = row.get('assetPctRaw')
        row['assetPct'] = raw * multiplier if isinstance(raw, (int, float)) else None


def extract_equity_portfolio(path: Path) -> dict[str, Any]:
    candidates = []
    for sheet in read_xlsx(path):
        sheet_name = normalize_text(sheet['name'])
        if sheet_name != 'سهام' and 'سرمایه گذاری در سهام' not in sheet_name:
            continue
        headers, header_end = _header_map(sheet['rows'])
        if not headers:
            continue
        holdings = []
        excluded_derivatives = 0
        for row_index, row in enumerate(sheet['rows'][header_end + 1:], header_end + 1):
            label = normalize_text(_row_value(row, headers.get('label')))
            if not label or is_non_holding_label(label):
                continue
            if DERIVATIVE_PATTERN.search(label):
                excluded_derivatives += 1
                continue
            quantity = _as_number(_row_value(row, headers.get('quantity')))
            if not isinstance(quantity, (int, float)) or quantity <= 0:
                continue
            company_name, holding_symbol = _split_holding_label(label)
            holdings.append({
                'name': company_name,
                'symbol': holding_symbol,
                'label': label,
                'quantity': quantity,
                'marketPrice': _as_number(_row_value(row, headers.get('marketPrice'))),
                'cost': _as_number(_row_value(row, headers.get('cost'))),
                'marketValue': _as_number(_row_value(row, headers.get('marketValue'))),
                'assetPctRaw': _as_number(_row_value(row, headers.get('assetPct'))),
                'assetPct': None,
                'sheetName': sheet['name'],
                'row': row_index + 1,
            })
        if holdings:
            _normalize_percentages(holdings)
            candidates.append({
                'sheetName': sheet['name'], 'headers': headers, 'holdings': holdings,
                'excludedDerivativeCount': excluded_derivatives,
            })
    if not candidates:
        return {'status': 'review', 'statusDetail': 'جدول معتبر سهام در فایل پیدا نشد', 'holdings': []}

    chosen = max(candidates, key=lambda item: (len(item['holdings']), normalize_text(item['sheetName']) == 'سهام'))
    holdings = chosen['holdings']
    invalid = [row for row in holdings if isinstance(row.get('assetPct'), (int, float)) and not 0 <= row['assetPct'] <= 100.5]
    missing_pct = [row for row in holdings if row.get('assetPct') is None]
    total_pct = sum(row['assetPct'] for row in holdings if isinstance(row.get('assetPct'), (int, float)))
    warnings = []
    if invalid or total_pct > 100.5:
        warnings.append(f'جمع یا واحد درصد سهام نامعتبر است: {total_pct:.2f}٪')
    if missing_pct:
        warnings.append(f'درصد {len(missing_pct)} ردیف سهام موجود نیست')
    if len(candidates) > 1:
        warnings.append('بیش از یک شیت سهام معتبر پیدا شد؛ شیت با بیشترین ردیف استفاده شد')
    status = 'ok' if not warnings else 'review'
    holdings.sort(key=lambda row: (row.get('assetPct') is not None, row.get('assetPct') or 0, row['quantity']), reverse=True)
    return {
        'status': status,
        'statusDetail': 'استخراج شد' if status == 'ok' else '؛ '.join(warnings),
        'sheetName': chosen['sheetName'],
        'holdingCount': len(holdings),
        'stockAssetPct': total_pct if not invalid and total_pct <= 100.5 else None,
        'excludedDerivativeCount': chosen['excludedDerivativeCount'],
        'holdings': holdings,
        'warnings': warnings,
    }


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
    result = {
        'fundId': str(fund.get('id') or ''), 'symbol': symbol, 'fundName': fund_name,
        'requestedReportEndDate': normalize_text(end_date), 'reportEndDate': None,
        'isDateFallback': False, 'status': 'review', 'statusDetail': '',
    }
    try:
        reports = search_reports(
            symbol,
            end_date,
            cache_dir=search_cache_dir,
            refresh_cache=refresh_search_cache,
        )
        report = select_portfolio_report(
            reports, end_date, expected_symbol=symbol,
            company_contains=fund.get('codalCompanyContains'),
        )
        if report is None and allow_date_fallback:
            report = select_nearest_portfolio_report(
                reports, end_date, expected_symbol=symbol,
                company_contains=fund.get('codalCompanyContains'),
            )
        if report is None:
            result['statusDetail'] = 'گزارش این ماه یا گزارش قدیمی‌تر قابل‌استفاده در کدال پیدا نشد'
            return result
        actual_end_date = extract_report_end_date(report.get('Title')) or normalize_text(end_date)
        is_fallback = actual_end_date != normalize_text(end_date)
        raw_dir.mkdir(parents=True, exist_ok=True)
        raw_path = raw_dir / f"{safe_filename(fund.get('id'))}_{safe_filename(symbol)}_{safe_filename(actual_end_date)}.xlsx"
        download = download_report_workbook(report, raw_path, preferred_label=symbol)
        extracted = extract_equity_portfolio(raw_path)
        result.update({
            'status': extracted['status'],
            'statusDetail': (
                f'استخراج شد؛ نزدیک‌ترین گزارش مربوط به {actual_end_date} است'
                if extracted['status'] == 'ok' and is_fallback else extracted['statusDetail']
            ),
            'reportEndDate': actual_end_date, 'isDateFallback': is_fallback,
            'codalSymbol': normalize_text(report.get('Symbol')),
            'tracingNo': report.get('TracingNo'),
            'publishDateTime': normalize_text(report.get('PublishDateTime')),
            'reportTitle': normalize_text(report.get('Title')),
            'sourceUrl': urllib.parse.urljoin(CODAL_BASE_URL, report.get('Url') or report.get('AttachmentUrl')),
            'attachmentPageUrl': download['attachmentPageUrl'], 'downloadUrl': download['downloadUrl'],
            'rawFile': str(raw_path), 'sha256': download['sha256'], 'sizeBytes': download['sizeBytes'],
            'extracted': extracted,
        })
        raw_path.with_suffix('.leveraged.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        return result
    except Exception as error:
        result['statusDetail'] = str(error)
        return result


def load_cached_fund(fund: dict[str, Any], end_date: str, raw_dir: Path) -> dict[str, Any] | None:
    prefix = f"{safe_filename(fund.get('id'))}_"
    target = tuple(map(int, normalize_text(end_date).split('/')))
    candidates = []
    for path in raw_dir.glob(f'{prefix}*.xlsx'):
        match = re.search(r'_(\d{4})-(\d{2})-(\d{2})\.xlsx$', path.name)
        if match and tuple(map(int, match.groups())) <= target:
            candidates.append((tuple(map(int, match.groups())), path))
    if not candidates:
        return None
    actual, raw_path = max(candidates, key=lambda item: item[0])
    extracted = extract_equity_portfolio(raw_path)
    actual_end_date = f'{actual[0]:04d}/{actual[1]:02d}/{actual[2]:02d}'
    metadata_path = raw_path.with_suffix('.leveraged.json')
    if not metadata_path.exists():
        # Early archives used a plain .json sidecar. Keep those source links and
        # Codal identifiers when an archived workbook is reprocessed offline.
        metadata_path = raw_path.with_suffix('.json')
    result = json.loads(metadata_path.read_text(encoding='utf-8')) if metadata_path.exists() else {}
    result.update({
        'fundId': str(fund.get('id') or ''), 'symbol': normalize_text(fund.get('symbol')),
        'fundName': normalize_text(fund.get('name')), 'requestedReportEndDate': normalize_text(end_date),
        'reportEndDate': actual_end_date, 'isDateFallback': actual_end_date != normalize_text(end_date),
        'status': extracted['status'],
        'statusDetail': (
            f'از فایل خام بایگانی‌شده بازخوانی شد؛ تاریخ واقعی {actual_end_date}'
            if extracted['status'] == 'ok' and actual_end_date != normalize_text(end_date)
            else 'از فایل خام بایگانی‌شده بازخوانی شد' if extracted['status'] == 'ok' else extracted['statusDetail']
        ),
        'rawFile': str(raw_path), 'sha256': hashlib.sha256(raw_path.read_bytes()).hexdigest(),
        'sizeBytes': raw_path.stat().st_size, 'extracted': extracted,
    })
    return result


def write_outputs(results: list[dict[str, Any]], output_dir: Path, end_date: str) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    slug = normalize_text(end_date).replace('/', '-')
    json_path = output_dir / f'leveraged-portfolios-{slug}.json'
    csv_path = output_dir / f'leveraged-holdings-{slug}.csv'
    payload = {
        'reportEndDate': normalize_text(end_date), 'generatedAt': datetime.now(timezone.utc).isoformat(),
        'fundCount': len(results), 'okCount': sum(row.get('status') == 'ok' for row in results),
        'reviewCount': sum(row.get('status') != 'ok' for row in results), 'results': results,
    }
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    fieldnames = ['fundId', 'fundSymbol', 'fundName', 'reportEndDate', 'holdingName', 'holdingSymbol', 'quantity', 'marketPrice', 'marketValue', 'assetPct', 'sourceUrl']
    with csv_path.open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for result in results:
            for holding in (result.get('extracted') or {}).get('holdings') or []:
                writer.writerow({
                    'fundId': result.get('fundId'), 'fundSymbol': result.get('symbol'), 'fundName': result.get('fundName'),
                    'reportEndDate': result.get('reportEndDate'), 'holdingName': holding.get('name'),
                    'holdingSymbol': holding.get('symbol'), 'quantity': holding.get('quantity'),
                    'marketPrice': holding.get('marketPrice'), 'marketValue': holding.get('marketValue'),
                    'assetPct': holding.get('assetPct'), 'sourceUrl': result.get('sourceUrl'),
                })
    return json_path, csv_path
