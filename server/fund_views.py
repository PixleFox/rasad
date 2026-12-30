import re
import math
from fund_unit_adjustments import comparable_return
from fund_return_policy import normalize as normalize_return, pair as return_pair
from fund_display_names import with_display_name
from datetime import date, timedelta


RETURN_FIELDS = (
    ('daily', 'dailyEfficiency'),
    ('weekly', 'weeklyEfficiency'),
    ('monthly', 'monthlyEfficiency'),
    ('quarterly', 'quarterlyEfficiency'),
    ('sixMonth', 'sixMonthEfficiency'),
    ('annual', 'annualEfficiency'),
)


def number(value, positive=False):
    try:
        result = float(value)
        if positive and result <= 0:
            return None
        return result
    except (TypeError, ValueError):
        return None


def identity(item):
    value = str(item.get('_rasadIdentityKey') or '').strip()
    if value:
        return value
    ins_code = str(item.get('insCode') or '').strip()
    if ins_code:
        return f'ins:{ins_code}'
    reg_no = str(item.get('regNo') or '').strip()
    symbol = str(item.get('smallSymbolName') or '').strip()
    if reg_no and symbol:
        return f'reg-symbol:{reg_no}:{symbol}'
    return f'reg:{reg_no}' if reg_no else ''


def metric_eligible(item, field):
    observation = (item.get('_rasadFieldObservations') or {}).get(field) or {}
    return observation.get('eligible', True)


def source_value(item):
    for field in ('_rasadReturnValue', 'cancelNav', 'statisticalNav', 'issueNav'):
        value = number(item.get(field), positive=True)
        if value is not None:
            return value
    return None


def aum_value(item):
    return number(item.get('fundSize'), positive=True) or number(item.get('netAsset'), positive=True)


def actual_date(item):
    return item.get('_rasadReturnDate') or item.get('_rasadDataDate')


def public_fund(item, requested_date=None):
    """Normalize user-facing fields without modifying the stored snapshot."""
    row = with_display_name(normalize_return(item, requested_date), identity(item))
    observations = item.get('_rasadFieldObservations') or {}
    units = observations.get('units') or {}
    if (units.get('eligible') is False and not units.get('source')
            and not units.get('date') and number(item.get('investedUnits')) == 0):
        row['investedUnits'] = None
    if (str(item.get('regNo') or '') == '11626'
            and str(requested_date or '') >= '2026-07-18'):
        row['lifecycle'] = {'status': 'liquidated', 'sourceUrl': 'https://asamidfund.ir/'}
    return row


def public_fund_payload(payload):
    day = payload.get('requestedDate') or payload.get('date')
    return dict(payload, items=[public_fund(i, day) for i in payload.get('items') or []])


def light_fund(item, *, include_capacity=False):
    item = with_display_name(normalize_return(item), identity(item))
    nav = source_value({key: item.get(key) for key in ('cancelNav', 'statisticalNav', 'issueNav')})
    return {
        'id': identity(item),
        'regNo': item.get('regNo'),
        'name': item.get('name') or '',
        **({'registeredName': item['_rasadRegisteredName']} if item.get('_rasadRegisteredName') else {}),
        'symbol': item.get('smallSymbolName') or None,
        'type': item.get('fundType'),
        'dataDate': item.get('_rasadDataDate'),
        'aum': aum_value(item),
        'returns': {key: number(item.get(field)) for key, field in RETURN_FIELDS},
        **({'returnPeriods':item['_rasadPeriodReturnBasis']} if item.get('_rasadPeriodReturnBasis') else {}),
        'nav': nav,
        'returnValue': ranking_number(item.get('_rasadReturnValue'),positive=True),
        **({'units': number(item['investedUnits'], positive=True)} if item.get('investedUnits') else {}),
        'returnDate': item.get('_rasadReturnDate') or item.get('_rasadDataDate'),
        'returnSource': item.get('_rasadReturnSource'),
        **({'marketReturnValue':item['_rasadMarketReturnValue'],'marketReturnDate':item['_rasadMarketReturnDate']} if item.get('_rasadMarketReturnValue') else {}),
        **({'returnBasis': item['_rasadReturnBasis']} if item.get('_rasadReturnBasis') else {}),
        'isETF': item.get('typeOfInvest') == 'Negotiable',
        'manager': item.get('manager') or '',
        'managerRegNo': item.get('managerSeoRegisterNo') or None,
        'managerLegalName': item.get('_rasadRawManager') or None,
        'insCode': item.get('insCode') or None,
        'dividendDays': int(number(item.get('dividendIntervalPeriod')) or 0),
        'marketInstruments': item.get('_rasadMarketInstruments') or [],
        'fieldObservations': item.get('_rasadFieldObservations') or {},
        'dataQuality': item.get('_rasadDataQuality') or 'unknown',
        **({'lifecycle': item['lifecycle']} if item.get('lifecycle') else {}),
        **({'capacity': {
            'issuedUnits': item.get('_rasadIssuedUnits'),
            'maxUnits': item.get('_rasadMaxUnits'),
            'date': item.get('_rasadCapacityDataDate'),
        }} if include_capacity and item.get('_rasadCapacityValid') is True else {}),
    }


def light_payload(payload, *, include_capacity=False):
    return {
        'requestedDate': payload.get('requestedDate'),
        'date': payload.get('date'),
        'fetchedAt': payload.get('fetchedAt'),
        'coverage': payload.get('coverage'),
        'items': [light_fund(item, include_capacity=include_capacity) for item in public_fund_payload(payload)['items']],
    }


def monthly_dividend_fixed_income_payload(payload):
    """Public, compact view for monthly dividend fixed-income funds.

    `dividendIntervalPeriod == 1` is Fipiran's monthly distribution marker.
    Charity funds are excluded because their distributed benefit is not
    comparable with the cash return received by ordinary investors.
    """
    rows = []
    for item in payload.get('items') or []:
        name = normalize_text(item.get('name'))
        if int(number(item.get('fundType')) or 0) != 4:
            continue
        if int(number(item.get('dividendIntervalPeriod')) or 0) != 1:
            continue
        if 'نیکوکاری' in name:
            continue
        is_etf = item.get('typeOfInvest') == 'Negotiable'
        rows.append({
            'id': identity(item),
            'regNo': item.get('regNo'),
            'name': with_display_name(item, identity(item)).get('name') or '',
            'symbol': item.get('smallSymbolName') or None,
            'annualReturn': number(item.get('annualEfficiency')),
            'paymentIntervalMonths': 1,
            'purchaseMethod': 'brokerage' if is_etf else 'fund-website',
            'website': None if is_etf else item.get('websiteAddress'),
            'isETF': is_etf,
            'insCode': item.get('insCode') or None,
            'manager': item.get('manager') or '',
            'dataDate': actual_date(item) or payload.get('date'),
        })
    rows.sort(key=lambda row: (
        row['annualReturn'] is None,
        -(row['annualReturn'] or 0),
        normalize_text(row['name']),
    ))
    return {
        'requestedDate': payload.get('requestedDate'),
        'date': payload.get('date'),
        'fetchedAt': payload.get('fetchedAt'),
        'count': len(rows),
        'rows': rows,
    }


def detail_payload(payload, fund_id):
    for item in payload.get('items') or []:
        if identity(item) == fund_id:
            return {
                'requestedDate': payload.get('requestedDate'),
                'date': payload.get('date'),
                'fetchedAt': payload.get('fetchedAt'),
                'item': public_fund(item, payload.get('requestedDate') or payload.get('date')),
            }
    return None


def normalize_text(value):
    return re.sub(r'\s+', ' ', str(value or '').replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک')).strip()


COMMODITY = {
    'سینرژی': 'energy', 'سیگلو': 'silver', 'سیمین': 'silver', 'سیلور': 'silver',
    'نقرابی': 'silver', 'نقران': 'silver', 'نقرسا': 'silver', 'نقرفام': 'silver',
    'نقرین': 'silver', 'پلاتا': 'silver', 'نقراط': 'silver', 'سیان': 'silver',
    'سیوان': 'silver', 'آرژان': 'silver', 'ماه': 'silver', 'نقرما': 'silver', 'نقرا': 'silver',
    'انرژیک': 'energy', 'انرژینو': 'energy',
    'سیلوا': 'silver', 'یاس': 'silver', 'نقرآمد': 'silver', 'نقراتی': 'silver', 'نهال': 'saffron',
}

SECTORS = {
    'آلکان': 'petrochemical', 'اکتان': 'petrochemical', 'پالایش': 'petrochemical',
    'پتروآبان': 'petrochemical', 'پتروآگاه': 'petrochemical', 'پتروپاداش': 'petrochemical',
    'پتروداریوش': 'petrochemical', 'پتروسورین': 'petrochemical', 'پتروصبا': 'petrochemical',
    'پتروفارس': 'petrochemical', 'پتروما': 'petrochemical', 'نفتوداریوش': 'petrochemical',
    'آذرین': 'metals', 'آلیاژ': 'metals', 'استیل': 'metals', 'پولاد': 'metals',
    'رویین': 'metals', 'فلزا': 'metals', 'فلزفارابی': 'metals', 'متال': 'metals', 'مسگون': 'metals',
    'بانکا': 'financial', 'بانکدار': 'financial', 'بانکو': 'financial', 'بانکیا': 'financial',
    'بازبیمه': 'financial', 'بنکر': 'financial', 'بنکوداریوش': 'financial', 'پناه': 'financial',
    'تراست': 'financial', 'چتر': 'financial', 'دارا یکم': 'financial', 'دلتا': 'financial',
    'اتوآگاه': 'auto', 'اتوکار': 'auto', 'اتوداریوش': 'auto', 'بهین رو': 'auto',
    'تخت گاز': 'auto', 'خودران': 'auto', 'چاشنی': 'food', 'سورنافود': 'food',
    'طعام': 'food', 'فرا الگوریتم': 'food', 'لذیذ': 'food', 'مزه': 'food',
    'نبات': 'food', 'نمک': 'food', 'سمان': 'cement', 'سیمانا': 'cement',
    'سیمانو': 'cement', 'سیمانیا': 'cement', 'دارونو': 'pharma', 'فارما کیان': 'pharma',
    'فارمانی': 'pharma', 'رسانا': 'mining', 'معدن': 'mining', 'ناوگان': 'transport',
    'امگا': 'energy', 'نیروانا': 'energy', 'ولتاژ': 'energy', 'یوتیلیتی': 'energy',
    'بانکپاد': 'financial', 'سیمان': 'cement', 'سمنتوداریوش': 'cement',
    'ولیوبانک': 'financial',
    # Verified exchange notices / managers; rank view shares the public fund categories.
    'حدید': 'mining', 'نیرونو': 'energy', 'فارس متال': 'metals',
    'بانکان': 'financial', 'پتروکاریز': 'petrochemical', 'بنزین': 'petrochemical',
    'امضا': 'financial', 'فروداریوش': 'metals', 'برق': 'energy',
}


def sector_key(value):
    return re.sub(r'[\u200c\u200d\u200e\u200f\s_-]', '', re.sub(r'[۲۴24]$', '', normalize_text(value)))

SECTOR_KEYS = {sector_key(k): v for k, v in SECTORS.items()}

def matches_subtype(item, fund_type, subtype):
    if not subtype or subtype == 'all':
        return True
    etf = item.get('typeOfInvest') == 'Negotiable'
    dividend = (number(item.get('dividendIntervalPeriod')) or 0) > 0
    if fund_type in (6, 7):
        return etf if subtype == 'etf' else not etf
    if fund_type == 4:
        return {
            'etfDividend': etf and dividend,
            'etfAccumulating': etf and not dividend,
            'issuanceDividend': not etf and dividend,
            'issuanceAccumulating': not etf and not dividend,
        }.get(subtype, True)
    symbol = re.sub(r'[۲۴24]$', '', normalize_text(item.get('smallSymbolName')))
    if fund_type == 5:
        inferred = COMMODITY.get(symbol)
        text = normalize_text(f"{item.get('name') or ''} {symbol}")
        inferred = inferred or ('silver' if re.search(r'نقر|سیمین|سیلور|پلاتا', text) else 'saffron' if re.search(r'زعفران|سحرخیز', text) else 'energy' if re.search(r'انرژی|نفت|برق|گاز', text) else 'gold')
        return inferred == subtype
    if fund_type == 21:
        inferred = SECTOR_KEYS.get(sector_key(item.get('smallSymbolName')))
        if not inferred:
            candidates = {SECTOR_KEYS.get(sector_key(v.get('symbol'))) for v in item.get('_rasadMarketInstruments') or [] if isinstance(v, dict)} - {None}
            if len(candidates) == 1:
                inferred = next(iter(candidates))
        if not inferred and 'صنایع تمدن' in normalize_text(item.get('name')):
            inferred = 'financial'
        return (inferred or 'unknown') == subtype
    return True


def ranking_field_valid(item, field):
    obs = (item.get('_rasadFieldObservations') or {}).get(field)
    if obs is None:
        return metric_eligible(item, field)
    if not obs.get('eligible', False) or not obs.get('date'):
        return False
    age, limit = number(obs.get('ageDays')), number(obs.get('maxAgeDays'))
    return (age is not None and math.isfinite(age) and age >= 0
            and (limit is None or age <= limit))

def ranking_observed_date(item, field):
    obs = (item.get('_rasadFieldObservations') or {}).get(field) or {}
    return obs.get('date') or (actual_date(item) if field == 'return' else item.get('_rasadAumDate'))

def ranking_number(value, positive=False):
    result = number(value, positive=positive)
    return result if result is not None and math.isfinite(result) else None

def ranking_baseline_valid(item):
    if not ranking_field_valid(item, 'return'):
        return False
    # An adjusted index of exactly one without any verified NAV/assets is often the
    # pre-secondary subscription/reference price; it is not a baseline return.
    if item.get('_rasadReturnBasis') == 'adjusted-index' and source_value(item) == 1:
        if not (aum_value(item) or any(number(item.get(k), positive=True) for k in ('cancelNav','statisticalNav','issueNav'))):
            return False
    return True

def ranking_active(item, reference):
    if int(number(item.get('fundType')) or 0) == 4:
        if 'نیکوکاری' in normalize_text(item.get('name')):
            return False
        if str(item.get('regNo') or '') == '11626' and str(reference or '') >= '2026-07-18':
            return False
    return True

def range_details(end_payload, start_payload):
    starts = {identity(i):i for i in start_payload.get('items') or []}
    return {identity(i):return_pair(starts.get(identity(i),{}),i,
                start_payload.get('requestedDate') or start_payload.get('date'),
                end_payload.get('requestedDate') or end_payload.get('date'))
            for i in end_payload.get('items') or []}

def range_values(end_payload, start_payload):
    return {k:ranking_number(v['value']) if v else None for k,v in range_details(end_payload,start_payload).items()}


def selection_coverage(items, payload):
    baseline = payload.get('date')
    current = fallback = undated = 0
    for item in items:
        observed = actual_date(item)
        if not observed:
            undated += 1
        elif observed == baseline:
            current += 1
        else:
            fallback += 1
    total = len(items)
    return {
        'requestedDate': payload.get('requestedDate'), 'dataDate': baseline,
        'lastReceivedAt': payload.get('fetchedAt'), 'total': total,
        'current': current, 'fallback': fallback, 'undated': undated,
        'sources': (payload.get('coverage') or {}).get('sources') or [],
        'valid': total == current + fallback + undated,
    }


def rankings_payload(end_payload, start_payload, prior_payload, fund_type=0, mode='return', subtype='all'):
    details = range_details(end_payload,start_payload)
    current_return = {k:ranking_number(v['value']) if v else None for k,v in details.items()}
    prior_return = range_values(start_payload, prior_payload)
    typed_items = [item for item in end_payload.get('items') or [] if ranking_active(item,end_payload.get('date')) and (not fund_type or int(item.get('fundType') or 0) == fund_type)]
    end_items = [item for item in typed_items if matches_subtype(item, fund_type, subtype)]
    start_items = {identity(item): item for item in start_payload.get('items') or []}

    def metric(item, prior=False):
        key = identity(item)
        reference = start_payload.get('date') if prior else end_payload.get('date')
        # Official issuer notice: asamidfund.ir (liquidated; retain historical data).
        if str(item.get('regNo') or '') == '11626' and str(reference or '') >= '2026-07-18':
            return None
        if mode == 'aum':
            target = start_items.get(key, {}) if prior else item
            return ranking_number(aum_value(target), positive=True) if ranking_field_valid(target, 'aum') else None
        return prior_return.get(key) if prior else current_return.get(key)

    def group_key(item):
        # Rank the selected universe once. The UI warns against comparing unlike asset classes.
        return 'all'

    groups = {}
    for item in end_items:
        if metric(item) is not None:
            groups.setdefault(group_key(item), []).append(item)
    current_ranks = {}
    totals = {}
    for group, items in groups.items():
        ordered = sorted(items, key=lambda item: metric(item), reverse=True)
        totals[group] = len(ordered)
        current_ranks.update({identity(item): rank for rank, item in enumerate(ordered, 1)})

    prior_groups = {}
    for key, item in start_items.items():
        if ranking_active(item,start_payload.get('date')) and (not fund_type or int(item.get('fundType') or 0) == fund_type) and matches_subtype(item, fund_type, subtype) and metric(item, True) is not None:
            prior_groups.setdefault(group_key(item), []).append(item)
    prior_ranks = {}
    for items in prior_groups.values():
        ordered = sorted(items, key=lambda item: metric(item, True), reverse=True)
        prior_ranks.update({identity(item): rank for rank, item in enumerate(ordered, 1)})

    rows = []
    for item in end_items:
        key = identity(item)
        row = light_fund(item)
        detail = details.get(key) or {}
        rank = current_ranks.get(key)
        prior_rank = prior_ranks.get(key)
        row.update({
            'rank': rank, 'totalRanked': totals.get(group_key(item), 0),
            'priorRank': prior_rank, 'rankChange': prior_rank - rank if rank and prior_rank else None,
            'value': metric(item), 'rangeReturn': current_return.get(key), 'actualDate': ranking_observed_date(item, 'return'),
            'rankingStartDate': detail.get('start') if mode == 'return' else ranking_observed_date(start_items.get(key, {}), 'aum'),
            'rankingEndDate': detail.get('end') if mode == 'return' else ranking_observed_date(item, 'aum'),
            **({'returnBasis':detail.get('basis'),'returnSource':detail.get('source'),'returnDate':detail.get('end'),'actualDate':detail.get('end')} if mode=='return' else {}),
        })
        rows.append(row)
    rows.sort(key=lambda row: (row['rank'] is None, row['rank'] or 10**9, row['name']))
    subtype_ids = {
        6: ('all', 'etf', 'issuance'), 7: ('all', 'etf', 'issuance'),
        4: ('all', 'etfDividend', 'etfAccumulating', 'issuanceDividend', 'issuanceAccumulating'),
        5: ('all', 'gold', 'silver', 'saffron', 'energy'),
        21: ('all', 'financial', 'petrochemical', 'metals', 'mining', 'auto', 'food', 'cement', 'pharma', 'energy', 'transport', 'unknown'),
    }.get(fund_type, ('all',))
    return {
        'startDate': start_payload.get('date'), 'endDate': end_payload.get('date'),
        'coverage': selection_coverage(end_items, end_payload), 'items': rows,
        'subtypeCounts': {key: sum(matches_subtype(item, fund_type, key) for item in typed_items) for key in subtype_ids},
    }


def prior_start(start_day, end_day):
    start = date.fromisoformat(start_day)
    duration = abs((date.fromisoformat(end_day) - start).days)
    return (start - timedelta(days=duration)).isoformat()
