#!/usr/bin/env python3
import base64
import json
import os
import re
import threading
import time
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from db import connect as database_connect
import b2b_api
import article_comments
from http_transfer import prepare_json
from manager_catalog import CATALOG as MANAGER_CATALOG, annotate_payload as annotate_manager_payload

from fipiran_store import compare_snapshot, fipiran_redemption_observations, fund_catalog_health, overlay_current_snapshot, read_compare_cache, write_compare_cache
from fund_return_periods import enrich as enrich_return_periods
from fund_views import detail_payload, light_payload, monthly_dividend_fixed_income_payload, prior_start, public_fund_payload, rankings_payload
from fixed_income_rates import calculate_fixed_income_daily_rates, calculate_fixed_income_market_returns
from fund_flow_history import calculate_category_flow_history, calculate_fund_flow_history
from gold_portfolio_store import ensure_schema as ensure_gold_portfolio_schema, latest_payload as latest_gold_portfolio_payload
from silver_portfolio_store import latest_payload as latest_silver_portfolio_payload
from leveraged_portfolio_store import latest_payload as latest_leveraged_portfolio_payload
from rasad_asset_classes import from_record as leveraged_asset_classes
from new_fund_events import read_new_fund_events
from manager_rank_history import calculate_manager_rank_history, manager_identity
from manager_aum_benchmark import MANAGER_BENCHMARKS, calculate_manager_aum_benchmark
from fund_aum_benchmark import calculate_fund_aum_benchmark
from inflation_store import ensure_schema as ensure_inflation_schema, latest_payload as latest_inflation_payload
from market_benchmark_store import ensure_schema as ensure_market_benchmark_schema, latest_payload as latest_market_benchmark_payload, range_payload as market_benchmark_range_payload
from data_pipeline import health_payload as data_health_payload
from source_gateway import get_tsetmc_json
from commodity_bubble_quotes import read_observations as read_commodity_bubble_observations
from market_hours import TEHRAN, market_is_open

DB_PATH = os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
ADMIN_USER = os.getenv('RASAD_ADMIN_USER', 'admin')
ADMIN_PASSWORD = os.getenv('RASAD_ADMIN_PASSWORD', '')
TRIGGER_BASELINE_PATH = os.getenv('TRIGGER_BASELINE_PATH', '/var/lib/rasad/trigger_baseline.json')
API_PORT = int(os.getenv('RASAD_API_PORT', '8787'))
HISTORICAL_EXECUTOR = ThreadPoolExecutor(max_workers=3)
HISTORICAL_JOBS = {}
HISTORICAL_JOBS_LOCK = threading.Lock()
COMPARE_EXECUTOR = ThreadPoolExecutor(max_workers=3)
COMPARE_JOBS = {}
COMPARE_JOBS_LOCK = threading.Lock()
TSETMC_BATCH_EXECUTOR = ThreadPoolExecutor(max_workers=12)
TSETMC_BATCH_CACHE = {}
TSETMC_BATCH_PENDING = {}
TSETMC_BATCH_LOCK = threading.Lock()
TSETMC_BATCH_TTL_SECONDS = 20
SCHEMA_READY = False
SCHEMA_LOCK = threading.Lock()
COMPARE_DTO_FIELDS = (
    'regNo', 'name', '_rasadRegisteredName', 'fundType', 'typeOfInvest', 'fundSize', 'netAsset',
    'initiationDate', 'annualEfficiency', 'statisticalNav', 'cancelNav',
    'issueNav', 'investedUnits', 'websiteAddress', 'manager', 'stock', 'bond', 'lifecycle',
    'other', 'cash', 'deposit', 'dividendIntervalPeriod', 'smallSymbolName',
    'dailyEfficiency', 'weeklyEfficiency', 'monthlyEfficiency', 'quarterlyEfficiency', 'sixMonthEfficiency', '_rasadPeriodReturnBasis',
    'insCode', '_rasadDataDate', '_rasadIdentityKey', '_rasadFirstSeen',
    '_rasadLastSeen', '_rasadIdentitySource',
    '_rasadUnitsSource', '_rasadUnitsDate', '_rasadFlowUnits',
    '_rasadFlowUnitsSource', '_rasadFlowUnitsDate', '_rasadFlowNav', '_rasadReturnBasis', '_rasadNavSource',
    '_rasadNavDate', '_rasadAumSource', '_rasadAumDate',
    '_rasadReturnValue', '_rasadReturnSource', '_rasadReturnDate',
    '_rasadMarketReturnValue', '_rasadMarketReturnDate', '_rasadMarketReturnBasis',
    '_rasadRequestedDate', '_rasadFieldObservations', '_rasadDataQuality',
    '_rasadCapacityValid', '_rasadFundAtCapacity', '_rasadIssuedUnits',
    '_rasadMaxUnits', '_rasadRemainingUnits', '_rasadCapacityDataDate',
    '_rasadManagerId', '_rasadRawManager', '_rasadManagerCatalogVersion',
)


def compact_compare_payload(payload_json, fund_type=None):
    payload = json.loads(payload_json)
    if fund_type is not None:
        payload['items'] = [item for item in payload.get('items', [])
                            if str(item.get('fundType')) == str(fund_type)]
    payload = public_fund_payload(enrich_return_periods(annotate_manager_payload(payload)))
    items = payload.get('items') or []
    payload['items'] = [
        {key: item[key] for key in COMPARE_DTO_FIELDS if key in item}
        for item in items
    ]
    return json.dumps(payload, ensure_ascii=False, separators=(',', ':'))


STORED_COMPARE_LOCKS = tuple(threading.Lock() for _ in range(16))


@lru_cache(maxsize=16)
def stored_compare_json(day, time_bucket):
    payload = compare_snapshot(day, local_only=True)
    return json.dumps(payload, ensure_ascii=False, separators=(',', ':')) if payload else None


def commodity_session_quotes(db, metal, today=None):
    """Historical underlying quote sets aligned to the fund's actual market session."""
    from update_gold_portfolios import gregorian_to_jalali
    today=today or datetime.now(TEHRAN).date()
    dates=[today-timedelta(days=i) for i in range(8)]
    iso_days=[x.isoformat() for x in dates]
    jalali_days={("%04d/%02d/%02d" % gregorian_to_jalali(x.year,x.month,x.day)):x.isoformat() for x in dates}
    symbols=('XAUUSD','USD','IR_GOLD_18K','IR_COIN_BAHAR','IR_COIN_EMAMI','IR_COIN_HALF','IR_COIN_QUARTER','IR_COIN_1G') if metal=='gold' else ('XAGUSD','USD')
    codes=('GoldBar','GoldCoin') if metal=='gold' else ('SilverBar',)
    # Limit queries to eight calendar days, then select the last observed quote
    # at/before that session's close. No settlement dated the next session.
    marks=','.join('?' for _ in symbols)
    market_rows=db.execute(f"""SELECT symbol,name,price,unit,source_date,source_time,fetched_at
        FROM gold_market_prices WHERE symbol IN ({marks})
        AND source_date BETWEEN ? AND ?
        ORDER BY source_time DESC,fetched_at DESC""",symbols+(min(iso_days),max(iso_days))).fetchall()
    imarks=','.join('?' for _ in codes)
    ime_rows=db.execute(f"""SELECT contract_code,contract_id,contract_description,commodity_name,
        price_rial,price_type,contract_size,currency,source_date,last_update,fetched_at
        FROM ime_gold_prices WHERE contract_code IN ({imarks})
        AND source_date BETWEEN ? AND ? AND price_type='last_trade'
        ORDER BY last_update DESC,fetched_at DESC""",codes+(min(jalali_days),max(jalali_days))).fetchall()
    def acceptable(day,clock):
        if not isinstance(clock,str) or not re.fullmatch(r'\d{2}:\d{2}:\d{2}',clock):return False
        d=datetime.strptime(day,'%Y-%m-%d').date()
        cap='15:00:00' if d.weekday()==3 else '18:00:00'
        return clock<=cap
    prices_by_day={};ime_by_day={}
    for raw in market_rows:
        r=dict(raw);day=r.get('source_date');clock=r.get('source_time')
        if day in iso_days and acceptable(day,clock):
            prices_by_day.setdefault(day,{}).setdefault(r['symbol'],r)
    for raw in ime_rows:
        r=dict(raw);day=jalali_days.get(r.get('source_date'));stamp=str(r.get('last_update') or '')
        if day and stamp[:10]==day and acceptable(day,stamp[11:19]):
            ime_by_day.setdefault(day,{}).setdefault(r['contract_code'],r)
    results={}
    for day,prices in prices_by_day.items():
        ime=ime_by_day.get(day,{})
        required=('USD','XAUUSD') if metal=='gold' else ('USD','XAGUSD')
        if any(k not in prices for k in required) or any(k not in ime for k in codes):continue
        clocks=[prices[k]['source_time'] for k in required]+[ime[k]['last_update'][11:19] for k in codes]
        seconds=[sum(int(v)*m for v,m in zip(c.split(':'),(3600,60,1))) for c in clocks]
        if max(seconds)-min(seconds)>5400:continue
        try:
            if metal=='gold':
                value=calculate_gold_underlying_bubbles(prices,ime)
                implied=calculate_gold_implied_dollars(prices) if all(k in prices for k in symbols) else None
                results[day]={**value,'prices':prices,'imePrices':ime,'impliedDollarAssets':implied}
            else:
                value=calculate_silver_underlying_bubble(prices,ime['SilverBar'])
                results[day]={**value,'prices':prices,'imePrice':ime['SilverBar']}
        except (KeyError,TypeError,ValueError,ZeroDivisionError):
            continue
    return results


def calculate_gold_underlying_bubbles(prices, ime_prices):
    ounce_usd = float(prices['XAUUSD']['price'])
    usd_toman = float(prices['USD']['price'])
    gold_bar_rial = float(ime_prices['GoldBar']['price_rial'])
    gold_coin_rial = float(ime_prices['GoldCoin']['price_rial'])
    gold_bar_contract_size = float(ime_prices['GoldBar'].get('contract_size') or 10)
    gold_coin_contract_size = float(ime_prices['GoldCoin'].get('contract_size') or 1)
    fair_gold_gram = ounce_usd * usd_toman / 31.1034768
    gold_bar_purity = 0.995
    coin_pure_gold_grams = 7.322382
    return {
        'goldBarBubblePct': (
            gold_bar_rial * gold_bar_contract_size / 10
            / (fair_gold_gram * gold_bar_purity) - 1
        ) * 100,
        'goldCoinBubblePct': (
            gold_coin_rial * gold_coin_contract_size / 10
            / (fair_gold_gram * coin_pure_gold_grams) - 1
        ) * 100,
        'fairGold24KTomanPerGram': fair_gold_gram,
        'goldBarPurity': gold_bar_purity,
        'coinPureGoldGrams': coin_pure_gold_grams,
        'goldBarContractSize': gold_bar_contract_size,
        'goldCoinContractSize': gold_coin_contract_size,
    }


def calculate_silver_underlying_bubble(prices, ime_price):
    ounce_usd = float(prices['XAGUSD']['price'])
    usd_toman = float(prices['USD']['price'])
    silver_bar_rial = float(ime_price['price_rial'])
    fair_silver_gram = ounce_usd * usd_toman / 31.1034768
    purity = 0.9999
    return {
        'silverBarBubblePct': (silver_bar_rial / 10 / (fair_silver_gram * purity) - 1) * 100,
        'fairSilver9999TomanPerGram': fair_silver_gram * purity,
        'silverBarPurity': purity,
    }


def calculate_gold_implied_dollars(prices):
    ounce_usd = float(prices['XAUUSD']['price'])
    if ounce_usd <= 0:
        raise ValueError('invalid ounce price')
    troy_ounce_grams = 31.1034768

    def implied(symbol, pure_gold_grams):
        price_toman = float(prices[symbol]['price'])
        if price_toman <= 0 or pure_gold_grams <= 0:
            raise ValueError(f'invalid gold asset price: {symbol}')
        return price_toman * troy_ounce_grams / (ounce_usd * pure_gold_grams)

    return {
        'gold18K': implied('IR_GOLD_18K', 0.75),
        'coinBahar': implied('IR_COIN_BAHAR', 7.322382),
        'coinEmami': implied('IR_COIN_EMAMI', 7.322382),
        'coinHalf': implied('IR_COIN_HALF', 7.322382 / 2),
        'coinQuarter': implied('IR_COIN_QUARTER', 7.322382 / 4),
        'coin1G': implied('IR_COIN_1G', 0.909),
        'usd': float(prices['USD']['price']),
    }


def connect():
    global SCHEMA_READY
    db = database_connect(DB_PATH)
    if SCHEMA_READY:
        return db
    with SCHEMA_LOCK:
        if SCHEMA_READY:
            return db
        db.executescript('''
      CREATE TABLE IF NOT EXISTS export_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone TEXT NOT NULL UNIQUE,
        phone_verified INTEGER NOT NULL DEFAULT 0,
        otp_enabled INTEGER NOT NULL DEFAULT 0,
        consent_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS export_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES export_users(id) ON DELETE CASCADE,
        page TEXT NOT NULL,
        file_name TEXT NOT NULL,
        exported_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS export_events_user_idx ON export_events(user_id);
      CREATE TABLE IF NOT EXISTS risk_assessments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        age INTEGER NOT NULL,
        gender TEXT NOT NULL,
        consent_at TEXT NOT NULL,
        answers_json TEXT NOT NULL,
        score INTEGER NOT NULL,
        profile_code TEXT NOT NULL,
        profile_title TEXT NOT NULL,
        dimensions_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS risk_assessments_phone_idx ON risk_assessments(phone);
      CREATE INDEX IF NOT EXISTS risk_assessments_created_idx ON risk_assessments(created_at DESC);
      CREATE TABLE IF NOT EXISTS exchange_rates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        price_toman REAL NOT NULL,
        source_date TEXT,
        source_time TEXT,
        source_timestamp INTEGER,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS exchange_rates_symbol_fetched_idx ON exchange_rates(symbol, fetched_at DESC);
      CREATE TABLE IF NOT EXISTS tsetmc_quality_cache (
        ins_code TEXT PRIMARY KEY,
        quality_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS tsetmc_quality_cache_updated_idx ON tsetmc_quality_cache(updated_at DESC);
      CREATE TABLE IF NOT EXISTS gold_market_prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        symbol TEXT NOT NULL,
        name TEXT,
        price REAL NOT NULL,
        unit TEXT NOT NULL,
        source_date TEXT,
        source_time TEXT,
        source_timestamp INTEGER,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS gold_market_prices_symbol_fetched_idx
        ON gold_market_prices(symbol, fetched_at DESC);
      CREATE TABLE IF NOT EXISTS ime_gold_prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_code TEXT NOT NULL,
        contract_id INTEGER,
        contract_description TEXT,
        commodity_name TEXT,
        price_rial REAL NOT NULL,
        price_type TEXT NOT NULL,
        contract_size REAL,
        currency TEXT NOT NULL,
        source_date TEXT,
        last_update TEXT,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ime_gold_prices_contract_fetched_idx
        ON ime_gold_prices(contract_code, fetched_at DESC);
        ''')
        article_comments.ensure_schema(db)
        ensure_gold_portfolio_schema(db)
        ensure_inflation_schema(db)
        ensure_market_benchmark_schema(db)
        SCHEMA_READY = True
    return db


class Handler(BaseHTTPRequestHandler):
    def send_json_bytes(self, status, body, cache_control='no-store', extra_headers=None):
        transfer_headers = {}
        if status == 200:
            conditional = self.command == 'GET' and urlparse(self.path).path in (
                '/api/funds/compare', '/api/funds/list', '/api/rankings',
                '/api/managers/catalog',
            ) and not self.headers.get('Authorization') and not self.headers.get('Cookie')
            status, body, transfer_headers = prepare_json(
                body, self.headers.get('Accept-Encoding', ''),
                self.headers.get('If-None-Match', ''), conditional,
            )
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache_control)
        for key, value in transfer_headers.items():
            self.send_header(key, value)
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data, cache_control='no-store', extra_headers=None):
        body = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
        self.send_json_bytes(status, body, cache_control, extra_headers)

    def send_compare_payload(self, payload_json, cache_status, compact=False, fund_type=None):
        if compact:
            payload_json = compact_compare_payload(payload_json, fund_type)
        else:
            payload_json = json.dumps(public_fund_payload(enrich_return_periods(annotate_manager_payload(json.loads(payload_json)))), ensure_ascii=False, separators=(',', ':'))
        self.send_json_bytes(
            200,
            payload_json.encode(),
            'no-store, max-age=0',
            {'X-Rasad-Cache': cache_status},
        )

    def authorized(self):
        expected = base64.b64encode(f'{ADMIN_USER}:{ADMIN_PASSWORD}'.encode()).decode()
        return bool(ADMIN_PASSWORD) and self.headers.get('Authorization') == f'Basic {expected}'

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path in (article_comments.PUBLIC, article_comments.MODERATE):
            return article_comments.handle(self, parsed.path, {}, 'POST', connect)
        if self.path.startswith(b2b_api.PATH):
            return b2b_api.handle(self, urlparse(self.path).path)
        if self.path == '/api/tsetmc/batch':
            return self.get_tsetmc_batch()
        if self.path == '/api/risk-assessments':
            return self.save_risk_assessment()
        if self.path == '/api/tsetmc-quality-cache':
            return self.save_tsetmc_quality_cache()
        if self.path != '/api/export-leads':
            return self.send_json(404, {'error': 'not found'})
        try:
            length = min(int(self.headers.get('Content-Length', '0')), 4096)
            data = json.loads(self.rfile.read(length))
            phone = str(data.get('phone', '')).strip()
            if not re.fullmatch(r'09\d{9}', phone):
                return self.send_json(400, {'error': 'invalid phone'})
            page = str(data.get('page', ''))[:200]
            file_name = str(data.get('fileName', ''))[:120]
            now = datetime.now(timezone.utc).isoformat()
            with connect() as db:
                db.execute('INSERT INTO export_users(phone, consent_at, created_at, last_seen_at) VALUES(?,?,?,?) ON CONFLICT(phone) DO UPDATE SET last_seen_at=excluded.last_seen_at', (phone, now, now, now))
                user_id = db.execute('SELECT id FROM export_users WHERE phone=?', (phone,)).fetchone()['id']
                db.execute('INSERT INTO export_events(user_id,page,file_name,exported_at) VALUES(?,?,?,?)', (user_id, page, file_name, now))
            self.send_json(201, {'ok': True})
        except Exception:
            self.send_json(500, {'error': 'server error'})

    @staticmethod
    def risk_profile_from_score(score):
        ranges = ((12, 16, 'T1'), (17, 20, 'T2'), (21, 24, 'T3'), (25, 28, 'T4'), (29, 32, 'T5'), (33, 35, 'T6'), (36, 38, 'T7'), (39, 41, 'T8'), (42, 44, 'T9'), (45, 48, 'T10'))
        return next((code for lower, upper, code in ranges if lower <= score <= upper), None)

    def save_risk_assessment(self):
        try:
            length = min(int(self.headers.get('Content-Length', '0')), 65536)
            data = json.loads(self.rfile.read(length))
            name = str(data.get('name', '')).strip()[:120]
            phone = str(data.get('phone', '')).strip()
            age = int(data.get('age', 0))
            gender = str(data.get('gender', '')).strip()[:40]
            answers = data.get('answers', [])
            score = int(data.get('score', 0))
            profile_code = str(data.get('profileCode', '')).strip()[:8]
            profile_title = str(data.get('profileTitle', '')).strip()[:120]
            dimensions = data.get('dimensions', {})
            valid_answers = isinstance(answers, list) and len(answers) == 12 and all(isinstance(value, int) and 1 <= value <= 4 for value in answers)
            valid_dimensions = isinstance(dimensions, dict) and all(key in dimensions for key in ('volatility', 'independence', 'discipline'))
            if len(name) < 2 or not re.fullmatch(r'09\d{9}', phone) or not 18 <= age <= 100 or not gender or not data.get('consent') or not valid_answers or sum(answers) != score or not 12 <= score <= 48 or profile_code != self.risk_profile_from_score(score) or not valid_dimensions:
                return self.send_json(400, {'error': 'invalid assessment'})
            now = datetime.now(timezone.utc).isoformat()
            with connect() as db:
                db.execute('''
                  INSERT INTO risk_assessments
                    (name, phone, age, gender, consent_at, answers_json, score, profile_code, profile_title, dimensions_json, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ''', (name, phone, age, gender, now, json.dumps(answers), score, profile_code, profile_title, json.dumps(dimensions), now))
            self.send_json(201, {'ok': True})
        except Exception:
            self.send_json(500, {'error': 'server error'})

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path in (article_comments.PUBLIC, article_comments.ADMIN):
            return article_comments.handle(self, parsed.path, parse_qs(parsed.query), 'GET', connect)
        if parsed.path.startswith(b2b_api.PATH):
            return b2b_api.handle(self, parsed.path)
        if parsed.path.startswith('/api/tsetmc/'):
            return self.get_tsetmc_gateway(parsed.path[len('/api/tsetmc/'):])
        if parsed.path == '/api/funds/performance-series':
            return self.get_fund_performance_series(parse_qs(parsed.query))
        if parsed.path == '/api/funds/compare':
            return self.get_fund_compare(parse_qs(parsed.query))
        if parsed.path == '/api/funds/list':
            return self.get_fund_list(parse_qs(parsed.query))
        if parsed.path == '/api/funds/detail':
            return self.get_fund_detail(parse_qs(parsed.query))
        if parsed.path == '/api/rankings':
            return self.get_rankings(parse_qs(parsed.query))
        if parsed.path == '/api/managers/catalog':
            return self.send_json(200, {
                'version': MANAGER_CATALOG['version'],
                'managers': MANAGER_CATALOG['managers'],
            }, 'public, max-age=300')
        if parsed.path == '/api/funds/manager-rank-history':
            return self.get_manager_rank_history(parse_qs(parsed.query))
        if parsed.path == '/api/funds/manager-aum-benchmark-history':
            return self.get_manager_aum_benchmark_history(parse_qs(parsed.query))
        if parsed.path == '/api/funds/aum-benchmark-history':
            return self.get_fund_aum_benchmark_history(parse_qs(parsed.query))
        if parsed.path == '/api/funds/catalog/health':
            return self.send_json(200, fund_catalog_health(), 'public, max-age=60')
        if parsed.path == '/api/data-health':
            with connect() as db:
                payload = data_health_payload(db)
            return self.send_json(200 if payload['status'] == 'healthy' else 503, payload, 'no-store')
        if parsed.path == '/api/funds/fixed-income/daily-average':
            return self.get_fixed_income_daily_average(parse_qs(parsed.query))
        if parsed.path == '/api/funds/fixed-income/market-returns':
            return self.get_fixed_income_market_returns(parse_qs(parsed.query))
        if parsed.path == '/api/funds/fixed-income/monthly-dividend':
            return self.get_monthly_dividend_fixed_income(parse_qs(parsed.query))
        if parsed.path == '/api/funds/category-flow-history':
            return self.get_category_flow_history(parse_qs(parsed.query))
        if parsed.path == '/api/funds/marketing-flow-history':
            return self.get_fund_marketing_flow_history(parse_qs(parsed.query))
        if parsed.path == '/api/funds/new-events':
            return self.get_new_fund_events(parse_qs(parsed.query))
        if parsed.path == '/api/trigger-baseline':
            return self.get_trigger_baseline()
        if parsed.path == '/api/exchange-rate':
            return self.get_exchange_rate()
        if parsed.path == '/api/inflation/latest':
            return self.get_inflation_latest()
        if parsed.path == '/api/market-benchmarks/latest':
            return self.get_market_benchmarks_latest()
        if parsed.path == '/api/market-benchmarks/range':
            return self.get_market_benchmarks_range(parse_qs(parsed.query))
        if parsed.path == '/api/tsetmc-quality-cache':
            return self.get_tsetmc_quality_cache(parse_qs(parsed.query))
        if parsed.path == '/api/gold-portfolios/latest':
            return self.get_gold_portfolios_latest()
        if parsed.path == '/api/silver-portfolios/latest':
            return self.get_silver_portfolios_latest()
        if parsed.path == '/api/leveraged-portfolios/latest':
            return self.get_leveraged_portfolios_latest()
        if parsed.path == '/api/leveraged-portfolios/history':
            return self.get_leveraged_portfolios_history(parse_qs(parsed.query))
        if parsed.path == '/api/leveraged-portfolios/assets':
            return self.get_leveraged_asset_classes(parse_qs(parsed.query))
        if parsed.path == '/api/gold-underlying-bubbles':
            return self.get_gold_underlying_bubbles()
        if parsed.path == '/api/silver-underlying-bubble':
            return self.get_silver_underlying_bubble()
        if parsed.path == '/api/risk-assessments/admin':
            return self.get_risk_assessments()
        if parsed.path != '/api/export-leads/admin':
            return self.send_json(404, {'error': 'not found'})
        if not self.authorized():
            self.send_response(401)
            self.send_header('WWW-Authenticate', 'Basic realm="Rasad Admin"')
            self.end_headers()
            return
        with connect() as db:
            rows = db.execute('''
              SELECT u.phone, u.phone_verified, u.consent_at, u.created_at,
                     u.last_seen_at, COUNT(e.id) export_count, MAX(e.exported_at) last_export_at
              FROM export_users u LEFT JOIN export_events e ON e.user_id=u.id
              GROUP BY u.id ORDER BY u.created_at DESC
            ''').fetchall()
            events = db.execute('''
              SELECT e.id, u.phone, e.page, e.file_name, e.exported_at
              FROM export_events e JOIN export_users u ON u.id=e.user_id
              ORDER BY e.exported_at DESC, e.id DESC
            ''').fetchall()
        self.send_json(200, {
            'rows': [dict(row) for row in rows],
            'events': [dict(event) for event in events],
        })

    def get_tsetmc_gateway(self, path):
        try:
            with connect() as db:
                payload, fetched_at, cache_status = get_tsetmc_json(db, path)
            return self.send_json(
                200,
                payload,
                'public, max-age=10, stale-while-revalidate=120',
                {'X-Rasad-Source-Date': fetched_at, 'X-Rasad-Source-Cache': cache_status},
            )
        except ValueError:
            return self.send_json(400, {'error': 'unsupported source path'})
        except Exception:
            return self.send_json(503, {'error': 'market source temporarily unavailable'})

    def get_tsetmc_batch(self):
        try:
            length = min(int(self.headers.get('Content-Length', '0')), 65536)
            data = json.loads(self.rfile.read(length))
            ins_codes = list(dict.fromkeys(
                str(value).strip() for value in (data.get('insCodes') or []) if str(value).strip()
            ))[:700]
            if not ins_codes or any(not re.fullmatch(r'\d{5,32}', value) for value in ins_codes):
                return self.send_json(400, {'error': 'invalid insCodes'})
            now = time.monotonic()
            items = {}
            missing = []
            with TSETMC_BATCH_LOCK:
                for code in ins_codes:
                    cached = TSETMC_BATCH_CACHE.get(code)
                    if cached and cached[0] > now:
                        items[code] = cached[1]
                    else:
                        missing.append(code)
            cache_misses = set(missing)

            refresh_codes = []
            if missing:
                paths = [
                    path
                    for code in missing
                    for path in (
                        f'ClientType/GetClientType/{code}/1/0',
                        f'ClosingPrice/GetClosingPriceInfo/{code}',
                    )
                ]
                placeholders = ','.join('?' for _ in paths)
                with connect() as db:
                    rows = db.execute(
                        f'''SELECT request_path,payload_json,fetched_at,expires_at
                            FROM source_http_cache
                            WHERE source_key='tsetmc' AND request_path IN ({placeholders})''',
                        paths,
                    ).fetchall()
                stored = {row['request_path']: row for row in rows}
                unresolved = []
                utc_now = datetime.now(timezone.utc)
                for code in missing:
                    client_path = f'ClientType/GetClientType/{code}/1/0'
                    price_path = f'ClosingPrice/GetClosingPriceInfo/{code}'
                    client_row = stored.get(client_path)
                    price_row = stored.get(price_path)
                    if not client_row or not price_row:
                        unresolved.append(code)
                        continue
                    client = json.loads(client_row['payload_json'])
                    price = json.loads(price_row['payload_json'])
                    items[code] = {
                        'clientType': client.get('clientType'),
                        'closingPriceInfo': price.get('closingPriceInfo'),
                        'fetchedAt': max(client_row['fetched_at'], price_row['fetched_at']),
                        'cache': 'persisted-cache',
                    }
                    if any(datetime.fromisoformat(row['expires_at']) <= utc_now for row in (client_row, price_row)):
                        refresh_codes.append(code)
                missing = unresolved

            def fetch_one(code):
                with connect() as db:
                    client, _, client_cache = get_tsetmc_json(db, f'ClientType/GetClientType/{code}/1/0')
                    price, fetched_at, price_cache = get_tsetmc_json(db, f'ClosingPrice/GetClosingPriceInfo/{code}')
                return code, {
                    'clientType': client.get('clientType'),
                    'closingPriceInfo': price.get('closingPriceInfo'),
                    'fetchedAt': fetched_at,
                    'cache': f'{client_cache},{price_cache}',
                }

            def schedule_fetch(code):
                with TSETMC_BATCH_LOCK:
                    existing = TSETMC_BATCH_PENDING.get(code)
                    if existing is not None:
                        return existing
                    future = TSETMC_BATCH_EXECUTOR.submit(fetch_one, code)
                    TSETMC_BATCH_PENDING[code] = future

                def complete(done):
                    with TSETMC_BATCH_LOCK:
                        if TSETMC_BATCH_PENDING.get(code) is done:
                            TSETMC_BATCH_PENDING.pop(code, None)
                        if not done.cancelled() and done.exception() is None:
                            _, payload = done.result()
                            TSETMC_BATCH_CACHE[code] = (
                                time.monotonic() + TSETMC_BATCH_TTL_SECONDS, payload,
                            )
                future.add_done_callback(complete)
                return future

            futures = [schedule_fetch(code) for code in missing]
            try:
                for future in as_completed(futures, timeout=50):
                    try:
                        code, payload = future.result()
                        items[code] = payload
                    except Exception:
                        continue
            except TimeoutError:
                pass  # Shared refreshes may still be serving another request.
            expires_at = time.monotonic() + TSETMC_BATCH_TTL_SECONDS
            with TSETMC_BATCH_LOCK:
                # Do not extend the lifetime of cache hits on every polling request.
                # Live-flow polls every 10 seconds while this cache lives for 20;
                # refreshing all expiry timestamps here would keep stale values forever.
                for code in cache_misses:
                    if code in items:
                        TSETMC_BATCH_CACHE[code] = (expires_at, items[code])
                if len(TSETMC_BATCH_CACHE) > 1500:
                    stale = [key for key, value in TSETMC_BATCH_CACHE.items() if value[0] <= time.monotonic()]
                    for key in stale:
                        TSETMC_BATCH_CACHE.pop(key, None)
            for code in refresh_codes:
                schedule_fetch(code)
            if data.get('view') == 'flow':
                fields = {
                    'clientType': ('dEven', 'buy_I_Volume', 'sell_I_Volume', 'buy_CountI', 'sell_CountI', 'buy_CountN', 'sell_CountN'),
                    'closingPriceInfo': ('dEven', 'pClosing', 'pDrCotVal', 'priceYesterday', 'qTotTran5J', 'qTotCap'),
                }
                items = {code: {
                    key: {field: row[key][field] for field in allowed if field in row[key]}
                    if isinstance(row.get(key), dict) else None
                    for key, allowed in fields.items()
                } for code, row in items.items()}
            return self.send_json(
                200,
                {'items': items, 'requested': len(ins_codes), 'returned': len(items)},
                'private, max-age=10',
                {'X-Rasad-Batch-Missing': str(len(ins_codes) - len(items))},
            )
        except (TypeError, ValueError, json.JSONDecodeError):
            return self.send_json(400, {'error': 'invalid request'})
        except Exception:
            return self.send_json(503, {'error': 'market batch temporarily unavailable'})

    def get_tsetmc_quality_cache(self, query):
        ins_code = str((query.get('insCode') or [''])[0]).strip()
        ins_codes_raw = str((query.get('insCodes') or [''])[0]).strip()
        if ins_codes_raw:
            ins_codes = list(dict.fromkeys(part.strip() for part in ins_codes_raw.split(',') if part.strip()))[:400]
            if not ins_codes or any(not re.fullmatch(r'\d{5,32}', code) for code in ins_codes):
                return self.send_json(400, {'error': 'invalid insCodes'})
            if query.get('view') == ['bubble']:
                try:
                    with connect() as db:
                        observations = read_commodity_bubble_observations(db, ins_codes)
                except Exception:
                    return self.send_json(503, {'error': 'dated fund bubble observations unavailable'}, 'no-store')
                return self.send_json(200, {'observations': observations}, 'public, max-age=10')
            placeholders = ','.join('?' for _ in ins_codes)
            with connect() as db:
                rows = db.execute(
                    f'SELECT ins_code, quality_json, updated_at FROM tsetmc_quality_cache WHERE ins_code IN ({placeholders})',
                    ins_codes,
                ).fetchall()
            return self.send_json(200, {
                'qualities': {row['ins_code']: json.loads(row['quality_json']) for row in rows},
                'updatedAt': {row['ins_code']: row['updated_at'] for row in rows},
            }, 'public, max-age=60, stale-while-revalidate=300')
        if not re.fullmatch(r'\d{5,32}', ins_code):
            return self.send_json(400, {'error': 'invalid insCode'})
        with connect() as db:
            row = db.execute(
                'SELECT quality_json, updated_at FROM tsetmc_quality_cache WHERE ins_code=?',
                (ins_code,),
            ).fetchone()
        if not row:
            return self.send_json(404, {'error': 'not found'})
        return self.send_json(200, {'quality': json.loads(row['quality_json']), 'updatedAt': row['updated_at']})

    def get_fixed_income_daily_average(self, query):
        requested_day = str((query.get('date') or [''])[0])
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day):
            return self.send_json(400, {'error': 'invalid date'})
        try:
            with connect() as db:
                payload = calculate_fixed_income_daily_rates(db, requested_day)
            return self.send_json(200, payload, 'public, max-age=300, stale-while-revalidate=3600')
        except ValueError:
            return self.send_json(400, {'error': 'invalid date'})
        except Exception:
            return self.send_json(503, {'error': 'fixed-income daily rates temporarily unavailable'})

    def get_fixed_income_market_returns(self, query):
        requested_day = str((query.get('date') or [''])[0])
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day):
            return self.send_json(400, {'error': 'invalid date'})
        try:
            with connect() as db:
                payload = calculate_fixed_income_market_returns(db, requested_day)
            return self.send_json(200, payload, self.fund_cache_control(requested_day))
        except ValueError:
            return self.send_json(400, {'error': 'invalid date'})
        except Exception:
            return self.send_json(503, {'error': 'fixed-income market returns temporarily unavailable'})

    def get_gold_portfolios_latest(self):
        with connect() as db:
            payload = latest_gold_portfolio_payload(db)
        if payload is None:
            return self.send_json(503, {'error': 'gold portfolio data unavailable'})
        return self.send_json(200, payload)

    def get_silver_portfolios_latest(self):
        with connect() as db:
            payload = latest_silver_portfolio_payload(db)
        if payload is None:
            return self.send_json(503, {'error': 'silver portfolio data unavailable'})
        return self.send_json(200, payload)

    def get_leveraged_portfolios_latest(self):
        with connect() as db:
            payload = latest_leveraged_portfolio_payload(db)
        if payload is None:
            return self.send_json(503, {'error': 'leveraged portfolio data unavailable'})
        return self.send_json(200, payload)

    def get_leveraged_portfolios_history(self, query):
        symbol = query.get('symbol', [''])[0]
        if symbol not in ('اهرم','توان','شتاب','جهش','موج','نارنج اهرم','بیدار','دوایکس','پیشران'):
            return self.send_json(400, {'error': 'unknown fund symbol'})
        with connect() as db:
            snapshots = db.execute('''
                SELECT id, fund_id, symbol, fund_name, requested_report_end_date, report_end_date,
                       is_date_fallback, status, holding_count, stock_asset_pct, source_url
                FROM leveraged_portfolio_snapshots
                WHERE symbol=? AND status='ok' AND report_end_date IS NOT NULL
                ORDER BY report_end_date DESC, requested_report_end_date DESC, stored_at DESC
            ''', (symbol,)).fetchall()
            rows = []
            seen = set()
            for item in snapshots:
                actual = item['report_end_date']
                if actual in seen or not (item['source_url'] or '').startswith('https://codal.ir/'):
                    continue
                holdings = db.execute('''
                    SELECT holding_name, holding_symbol, quantity, market_price, market_value, asset_pct
                    FROM leveraged_portfolio_holdings WHERE snapshot_id=?
                    ORDER BY asset_pct IS NULL, asset_pct DESC, market_value DESC
                ''', (item['id'],)).fetchall()
                if not holdings:
                    continue
                seen.add(actual)
                rows.append({'fundId': item['fund_id'], 'symbol': item['symbol'], 'fundName': item['fund_name'],
                    'reportEndDate': actual, 'requestedReportEndDate': item['requested_report_end_date'],
                    'status': item['status'], 'isDateFallback': bool(item['is_date_fallback']),
                    'holdingCount': item['holding_count'], 'stockAssetPct': item['stock_asset_pct'],
                    'sourceUrl': item['source_url'], 'holdings': [
                        {'name': h['holding_name'], 'symbol': h['holding_symbol'], 'quantity': h['quantity'],
                         'marketPrice': h['market_price'], 'marketValue': h['market_value'], 'assetPct': h['asset_pct']}
                        for h in holdings]})
        return self.send_json(200, {'symbol': symbol, 'rows': rows})

    def get_leveraged_asset_classes(self, query):
        symbol = query.get('symbol', [''])[0]
        date = query.get('reportDate', [''])[0]
        if symbol not in ('اهرم','توان','شتاب','جهش','موج','نارنج اهرم','بیدار','دوایکس','پیشران') or not re.fullmatch(r'14[0-9]{2}/[0-9]{2}/[0-9]{2}', date):
            return self.send_json(400, {'error': 'invalid fund or report date'})
        with connect() as db:
            row = db.execute('''
                SELECT payload_json FROM leveraged_portfolio_snapshots
                WHERE symbol=? AND report_end_date=? AND status='ok'
                  AND source_url LIKE ?
                ORDER BY requested_report_end_date DESC, stored_at DESC LIMIT 1
            ''',(symbol,date,'https://codal.ir/%')).fetchone()
        if not row:
            return self.send_json(404, {'error': 'report unavailable'})
        try:
            payload = leveraged_asset_classes(row)
        except (ValueError, OSError):
            return self.send_json(503, {'error': 'asset categories unavailable for this report'})
        return self.send_json(200,payload)

    def get_gold_underlying_bubbles(self):
        symbols = (
            'XAUUSD', 'USD', 'IR_GOLD_18K', 'IR_COIN_BAHAR',
            'IR_COIN_EMAMI', 'IR_COIN_HALF', 'IR_COIN_QUARTER', 'IR_COIN_1G',
        )
        with connect() as db:
            rows = db.execute('''
              SELECT symbol, name, price, unit, source_date, source_time, fetched_at
              FROM gold_market_prices p
              WHERE symbol IN (?, ?, ?, ?, ?, ?, ?, ?)
                AND id=(SELECT id FROM gold_market_prices WHERE symbol=p.symbol ORDER BY fetched_at DESC LIMIT 1)
            ''', symbols).fetchall()
            ime_rows = db.execute('''
              SELECT contract_code, contract_id, contract_description, commodity_name,
                     price_rial, price_type, contract_size, currency, source_date,
                     last_update, fetched_at
              FROM ime_gold_prices p
              WHERE contract_code IN ('GoldBar', 'GoldCoin')
                AND id=(SELECT id FROM ime_gold_prices WHERE contract_code=p.contract_code ORDER BY fetched_at DESC LIMIT 1)
            ''').fetchall()
            session_quotes=commodity_session_quotes(db,'gold')
        prices = {row['symbol']: dict(row) for row in rows}
        ime_prices = {row['contract_code']: dict(row) for row in ime_rows}
        if any(symbol not in prices for symbol in symbols):
            return self.send_json(503, {'error': 'gold underlying prices unavailable'})
        if any(code not in ime_prices for code in ('GoldBar', 'GoldCoin')):
            return self.send_json(503, {'error': 'IME gold prices unavailable'})
        try:
            calculated = calculate_gold_underlying_bubbles(prices, ime_prices)
            implied_dollars = calculate_gold_implied_dollars(prices)
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            return self.send_json(503, {'error': 'invalid gold underlying prices'})
        self.send_json(200, {
            **calculated,
            'impliedDollarAssets': implied_dollars,
            'sessionQuotes':session_quotes,
            'prices': prices,
            'imePrices': ime_prices,
            'calculation': 'weighted underlying bubble = bar allocation × bar bubble + coin allocation × coin bubble',
        })

    def get_silver_underlying_bubble(self):
        with connect() as db:
            price_rows = db.execute('''
              SELECT symbol, name, price, unit, source_date, source_time, fetched_at
              FROM gold_market_prices p
              WHERE symbol IN ('XAGUSD', 'USD')
                AND id=(SELECT id FROM gold_market_prices WHERE symbol=p.symbol ORDER BY fetched_at DESC LIMIT 1)
            ''').fetchall()
            ime_row = db.execute('''
              SELECT contract_code, contract_id, contract_description, commodity_name,
                     price_rial, price_type, contract_size, currency, source_date,
                     last_update, fetched_at
              FROM ime_gold_prices WHERE contract_code='SilverBar'
              ORDER BY fetched_at DESC LIMIT 1
            ''').fetchone()
            session_quotes=commodity_session_quotes(db,'silver')
        prices = {row['symbol']: dict(row) for row in price_rows}
        if any(symbol not in prices for symbol in ('XAGUSD', 'USD')) or not ime_row:
            return self.send_json(503, {'error': 'silver underlying prices unavailable'})
        try:
            calculated = calculate_silver_underlying_bubble(prices, ime_row)
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            return self.send_json(503, {'error': 'invalid silver underlying prices'})
        self.send_json(200, {
            **calculated, 'prices': prices, 'imePrice': dict(ime_row), 'sessionQuotes':session_quotes,
            'calculation': 'intrinsic bubble = silver allocation × silver bar bubble',
        })

    def save_tsetmc_quality_cache(self):
        try:
            length = min(int(self.headers.get('Content-Length', '0')), 32768)
            data = json.loads(self.rfile.read(length))
            ins_code = str(data.get('insCode', '')).strip()
            quality = data.get('quality')
            if not re.fullmatch(r'\d{5,32}', ins_code) or not isinstance(quality, dict):
                return self.send_json(400, {'error': 'invalid payload'})
            # Keep only the board-quality fields used by the frontend.
            allowed = {
                'pClose', 'pLastTrade', 'pRedTran', 'bubblePct', 'pYest', 'changePct',
                'trades', 'volume', 'avgMonthVol', 'mmVolBT', 'issuedUnits',
                'netFlowBT', 'avgDailyTrades', 'capacityValid', 'fundAtCapacity',
                'maxUnits', 'remainingUnits', 'capacityDataDate'
            }
            clean = {key: quality.get(key) for key in allowed if quality.get(key) is not None}
            if not clean or (not clean.get('capacityValid') and not clean.get('mmVolBT') and clean.get('changePct') is None):
                return self.send_json(400, {'error': 'empty quality'})
            now = datetime.now(timezone.utc).isoformat()
            with connect() as db:
                db.execute('''
                  INSERT INTO tsetmc_quality_cache(ins_code, quality_json, updated_at)
                  VALUES (?, ?, ?)
                  ON CONFLICT(ins_code) DO UPDATE SET
                    quality_json=excluded.quality_json,
                    updated_at=excluded.updated_at
                ''', (ins_code, json.dumps(clean, ensure_ascii=False, separators=(',', ':')), now))
            return self.send_json(200, {'ok': True, 'updatedAt': now})
        except Exception:
            return self.send_json(500, {'error': 'server error'})

    def get_fund_performance_series(self, query):
        import fund_performance_series
        try:
            # Limit resource usage for an anonymous, public endpoint.
            ids=tuple(dict.fromkeys(query.get('fund',[])))
            days=query.get('days',['365'])[0]
            if not 1<=len(ids)<=5 or any(not v or len(v)>180 for v in ids) or days not in ('30','90','180','365'):
                return self.send_json(400, {'error':'invalid chart request'})
            key=(ids,days,tuple(query.get('start',[])),tuple(query.get('end',[])))
            now=time.monotonic()
            with fund_performance_series.CACHE_LOCK:
                cached=fund_performance_series.CACHE.get(key)
            if cached and now-cached[0]<600:
                return self.send_json(200,cached[1],'public, max-age=120')
            if not fund_performance_series.QUERY_LOCK.acquire(blocking=False):
                return self.send_json(503, {'error':'chart service busy; retry'})
            try:
                with connect() as db:
                    if getattr(db,'is_postgres',False):
                        db.execute("SET LOCAL statement_timeout='8000ms'")
                    payload=fund_performance_series.build(db,query)
                with fund_performance_series.CACHE_LOCK:
                    if len(fund_performance_series.CACHE)>=64:
                        fund_performance_series.CACHE.pop(next(iter(fund_performance_series.CACHE)),None)
                    fund_performance_series.CACHE[key]=(now,payload)
            finally:
                fund_performance_series.QUERY_LOCK.release()
            return self.send_json(200,payload,'public, max-age=120')
        except ValueError:
            return self.send_json(400,{'error':'invalid chart request'})
        except Exception as exc:
            print('fund-performance-series:',str(exc)[:300],flush=True)
            return self.send_json(503,{'error':'historical data temporarily unavailable'})

    def get_fund_compare(self, query):
        requested_day = str((query.get('date') or [''])[0])
        compact = str((query.get('view') or [''])[0]) == 'compact'
        fund_type = (query.get('type') or [None])[0]
        if fund_type is not None and (not compact or not re.fullmatch(r'\d{1,2}', fund_type)):
            return self.send_json(400, {'error': 'invalid fund type'})
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day):
            return self.send_json(400, {'error': 'invalid date'})
        try:
            requested_date = datetime.strptime(requested_day, '%Y-%m-%d').date()
            today = datetime.now(TEHRAN).date()
            if requested_date > today + timedelta(days=1):
                return self.send_json(400, {'error': 'invalid date'})
            if query.get('view') == ['fipiran-nav']:
                return self.send_json(200, {
                    'source': 'fipiran', 'date': requested_day,
                    'items': fipiran_redemption_observations(requested_date),
                }, 'public, max-age=60')
            cached = read_compare_cache(requested_day)
            if cached:
                # Current observations may only be applied to the current day.
                payload = overlay_current_snapshot(json.loads(cached['payloadJson']), requested_day)
                return self.send_compare_payload(
                    json.dumps(payload, ensure_ascii=False, separators=(',', ':')),
                    'hit' if cached['fresh'] else 'stale', compact, fund_type,
                )
            stored_only = query.get('source') == ['stored']
            if stored_only or compact:
                # Interactive requests use the persisted as-of observations first.
                # Upstream fetches for one date must not block date changes.
                interval = 5 if requested_date >= today else (900 if requested_date < today - timedelta(days=2) else 120)  # Stable archive cache; current and recent dates stay unchanged.
                with STORED_COMPARE_LOCKS[hash(requested_day) % len(STORED_COMPARE_LOCKS)]:
                    payload_json = stored_compare_json(requested_day, int(time.monotonic() // interval))
                if payload_json is not None:
                    return self.send_compare_payload(payload_json, 'stored', compact, fund_type)
                if stored_only:
                    return self.send_json(404, {'error': 'no stored fund data for this date'})

            # Keep the existing noninteractive response contract.
            if not compact and requested_date >= datetime.now().date() - timedelta(days=365):
                payload = compare_snapshot(requested_day)
                return self.send_compare_payload(write_compare_cache(requested_day, payload), 'miss', compact, fund_type)

            # Cold archive requests share a bounded pool and one job per date.
            # Save the result as soon as the job finishes even if the user leaves.
            def materialize():
                return write_compare_cache(requested_day, compare_snapshot(requested_day))

            with HISTORICAL_JOBS_LOCK:
                job = HISTORICAL_JOBS.get(requested_day)
                if job is None:
                    for day, prior_job in list(HISTORICAL_JOBS.items()):
                        if prior_job.done():
                            HISTORICAL_JOBS.pop(day, None)
                    if len(HISTORICAL_JOBS) < 6:
                        job = HISTORICAL_EXECUTOR.submit(materialize)
                        HISTORICAL_JOBS[requested_day] = job
            if job is None or not job.done():
                return self.send_json(202, {'status': 'loading', 'date': requested_day})
            try:
                result = job.result()
            finally:
                with HISTORICAL_JOBS_LOCK:
                    if HISTORICAL_JOBS.get(requested_day) is job:
                        HISTORICAL_JOBS.pop(requested_day, None)
            return self.send_compare_payload(result, 'miss', compact, fund_type)
        except ValueError:
            return self.send_json(400, {'error': 'invalid date'})
        except Exception:
            return self.send_json(503, {'error': 'fund data temporarily unavailable'})

    def materialized_compare(self, requested_day):
        cached = read_compare_cache(requested_day)
        if cached:
            return annotate_manager_payload(overlay_current_snapshot(json.loads(cached['payloadJson']), requested_day)), 'hit' if cached['fresh'] else 'stale'
        payload = compare_snapshot(requested_day)
        write_compare_cache(requested_day, payload)
        return annotate_manager_payload(overlay_current_snapshot(payload, requested_day)), 'miss'

    def fund_cache_control(self, requested_day):
        if requested_day == datetime.now(TEHRAN).date().isoformat() and market_is_open():
            return 'no-store, max-age=0'
        return 'public, max-age=300, stale-while-revalidate=3600'

    def get_fund_list(self, query):
        requested_day = str((query.get('date') or [''])[0])
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day):
            return self.send_json(400, {'error': 'invalid date'})
        try:
            payload, cache_status = self.materialized_compare(requested_day)
            return self.send_json(
                200, light_payload(enrich_return_periods(payload), include_capacity=query.get('capacity') == ['1']),
                self.fund_cache_control(requested_day),
                {'X-Rasad-Cache': cache_status},
            )
        except (ValueError, RuntimeError):
            return self.send_json(503, {'error': 'fund data temporarily unavailable'})

    def get_monthly_dividend_fixed_income(self, query):
        requested_day = str((query.get('date') or [''])[0])
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day):
            return self.send_json(400, {'error': 'invalid date'})
        try:
            payload, cache_status = self.materialized_compare(requested_day)
            return self.send_json(
                200, monthly_dividend_fixed_income_payload(enrich_return_periods(payload)),
                self.fund_cache_control(requested_day),
                {'X-Rasad-Cache': cache_status},
            )
        except (ValueError, RuntimeError):
            return self.send_json(503, {'error': 'fund data temporarily unavailable'})

    def get_fund_detail(self, query):
        requested_day = str((query.get('date') or [''])[0])
        fund_id = str((query.get('id') or [''])[0]).strip()
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', requested_day) or not fund_id or len(fund_id) > 180:
            return self.send_json(400, {'error': 'invalid request'})
        try:
            payload, cache_status = self.materialized_compare(requested_day)
            detail = detail_payload(enrich_return_periods(payload), fund_id)
            if not detail:
                return self.send_json(404, {'error': 'fund not found'})
            return self.send_json(
                200, detail,
                self.fund_cache_control(requested_day),
                {'X-Rasad-Cache': cache_status},
            )
        except (ValueError, RuntimeError):
            return self.send_json(503, {'error': 'fund data temporarily unavailable'})

    def get_rankings(self, query):
        start_day = str((query.get('start') or [''])[0])
        end_day = str((query.get('end') or [''])[0])
        mode = str((query.get('mode') or ['return'])[0])
        subtype = str((query.get('subtype') or ['all'])[0])
        try:
            fund_type = int(str((query.get('type') or ['0'])[0]))
        except ValueError:
            return self.send_json(400, {'error': 'invalid type'})
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start_day) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end_day) or mode not in ('return', 'aum') or fund_type < 0 or fund_type > 99 or not re.fullmatch(r'[A-Za-z]+', subtype):
            return self.send_json(400, {'error': 'invalid ranking request'})
        try:
            prior_day = prior_start(start_day, end_day)
            end_payload, end_cache = self.materialized_compare(end_day)
            start_payload, _ = self.materialized_compare(start_day)
            prior_payload, _ = self.materialized_compare(prior_day)
            result = rankings_payload(enrich_return_periods(end_payload), start_payload, prior_payload, fund_type, mode, subtype)
            result.update({'requestedStart': start_day, 'requestedEnd': end_day, 'type': fund_type, 'mode': mode, 'subtype': subtype})
            return self.send_json(
                200, result,
                self.fund_cache_control(end_day),
                {'X-Rasad-Cache': end_cache},
            )
        except (ValueError, RuntimeError):
            return self.send_json(503, {'error': 'rankings temporarily unavailable'})

    def get_category_flow_history(self, query):
        start_day = str((query.get('start') or [''])[0])
        end_day = str((query.get('end') or [''])[0])
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start_day) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end_day):
            return self.send_json(400, {'error': 'invalid date range'})
        try:
            with connect() as db:
                payload = calculate_category_flow_history(db, start_day, end_day)
            self.send_json(200, payload, 'public, max-age=300, stale-while-revalidate=3600')
        except ValueError:
            self.send_json(400, {'error': 'invalid date range'})
        except Exception:
            self.send_json(503, {'error': 'flow history temporarily unavailable'})

    def get_fund_marketing_flow_history(self, query):
        fund_id = str((query.get('id') or [''])[0]).strip()
        start_day = str((query.get('start') or [''])[0])
        end_day = str((query.get('end') or [''])[0])
        if (not fund_id or len(fund_id) > 180
                or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start_day)
                or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end_day)):
            return self.send_json(400, {'error': 'invalid fund flow request'})
        try:
            with connect() as db:
                payload = calculate_fund_flow_history(db, fund_id, start_day, end_day)
            self.send_json(200, payload, 'public, max-age=300, stale-while-revalidate=3600')
        except ValueError:
            self.send_json(400, {'error': 'invalid fund flow request'})
        except Exception:
            self.send_json(503, {'error': 'fund flow history temporarily unavailable'})

    def get_manager_rank_history(self, query):
        try:
            start = str((query.get('start') or [''])[0])
            end = str((query.get('end') or [''])[0])
            start = start if re.fullmatch(r'\d{4}-\d{2}-\d{2}', start) else None
            end = end if re.fullmatch(r'\d{4}-\d{2}-\d{2}', end) else None
            max_points = int((query.get('maxPoints') or ['260'])[0])
            payload = calculate_manager_rank_history(DB_PATH, start, end, max_points)
            self.send_json(200, payload, 'public, max-age=300, stale-while-revalidate=3600')
        except (TypeError, ValueError):
            self.send_json(400, {'error': 'invalid manager rank history request'})
        except Exception:
            self.send_json(503, {'error': 'manager rank history temporarily unavailable'})

    def get_manager_aum_benchmark_history(self, query):
        targets = MANAGER_BENCHMARKS
        try:
            start = str((query.get('start') or [''])[0])
            end = str((query.get('end') or [''])[0])
            if (not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start)
                    or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end)):
                return self.send_json(400, {'error': 'invalid manager benchmark date range'})
            max_points = int((query.get('maxPoints') or ['240'])[0])
            current_day = datetime.now(TEHRAN).date().isoformat()
            # Historical snapshot parsing and the live current view are
            # independent. Run them together so a cold request stays below
            # the reverse-proxy timeout.
            current_future = COMPARE_EXECUTOR.submit(self.materialized_compare, current_day) if start <= current_day <= end else None
            with connect() as db:
                source = calculate_manager_aum_benchmark(db, start, end, max_points)
            by_id = {item['id']: item for item in source.get('funds', [])}
            current_view = light_payload(current_future.result()[0]) if current_future is not None else {}
            current_groups = {}
            seen_funds = set()
            for item in current_view.get('items', []):
                fund_id = item.get('id')
                manager_id = manager_identity(item.get('manager'))[0]
                aum = item.get('aum')
                if (not fund_id or fund_id in seen_funds or manager_id not in dict(targets)
                        or not isinstance(aum, (int, float)) or aum <= 0):
                    continue
                seen_funds.add(fund_id)
                group = current_groups.setdefault(manager_id, {'aum': 0.0, 'fundCount': 0})
                group['aum'] += float(aum)
                group['fundCount'] += 1
            observed_current_day = current_view.get('date')
            valid_current_day = None
            if isinstance(observed_current_day, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', observed_current_day):
                try:
                    parsed_current_day = datetime.strptime(observed_current_day, '%Y-%m-%d').date().isoformat()
                    if start <= parsed_current_day <= end:
                        valid_current_day = parsed_current_day
                except ValueError:
                    pass
            companies = []
            for manager_id, label in targets:
                manager = by_id.get(manager_id, {})
                series = [dict(point) for point in manager.get('series', []) if point.get('value') is not None]
                live_group = current_groups.get(manager_id)
                if live_group and valid_current_day:
                    live_point = {
                        'date': valid_current_day,
                        'value': round(live_group['aum'] / 1e10, 2),
                    }
                    series = [point for point in series if point['date'] != live_point['date']]
                    series.append(live_point)
                    series.sort(key=lambda point: point['date'])
                companies.append({
                    'id': manager_id,
                    'symbol': label,
                    'name': label,
                    'series': series,
                    'current': series[-1] if series else None,
                    'firstObservation': series[0]['date'] if series else None,
                    'currentFundCount': live_group['fundCount'] if live_group else None,
                })
            benchmark_dates = sorted({point['date'] for company in companies for point in company['series']})
            self.send_json(200, {
                'schemaVersion': 1,
                'availableStart': source.get('availableStart'),
                'availableEnd': source.get('availableEnd'),
                'startDate': benchmark_dates[0] if benchmark_dates else source.get('startDate'),
                'endDate': benchmark_dates[-1] if benchmark_dates else source.get('endDate'),
                'dates': benchmark_dates,
                'funds': companies,
            }, self.fund_cache_control(current_day))
        except (TypeError, ValueError):
            self.send_json(400, {'error': 'invalid manager benchmark request'})
        except Exception:
            self.send_json(503, {'error': 'manager benchmark history temporarily unavailable'})

    def get_fund_aum_benchmark_history(self, query):
        start = str((query.get('start') or [''])[0])
        end = str((query.get('end') or [''])[0])
        if (not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start)
                or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end)):
            return self.send_json(400, {'error': 'invalid benchmark date range'})
        try:
            max_points = int((query.get('maxPoints') or ['220'])[0])
            with connect() as db:
                payload = calculate_fund_aum_benchmark(db, start, end, max_points)
            self.send_json(200, payload, 'public, max-age=300, stale-while-revalidate=3600')
        except (TypeError, ValueError):
            self.send_json(400, {'error': 'invalid benchmark request'})
        except Exception:
            self.send_json(503, {'error': 'benchmark history temporarily unavailable'})

    def get_new_fund_events(self, query):
        try:
            days = int(str((query.get('days') or ['45'])[0]))
            with connect() as db:
                events = read_new_fund_events(db, days)
            self.send_json(200, {
                'events': events,
                'counts': {
                    'confirmed': sum(event['status'] == 'confirmed' for event in events),
                },
            }, 'public, max-age=300, stale-while-revalidate=1800')
        except (TypeError, ValueError):
            self.send_json(400, {'error': 'invalid days'})
        except Exception:
            self.send_json(503, {'error': 'new fund events temporarily unavailable'})

    def refresh_compare_in_background(self, requested_day):
        with COMPARE_JOBS_LOCK:
            job = COMPARE_JOBS.get(requested_day)
            if job is not None and not job.done():
                return

            def refresh():
                payload = compare_snapshot(requested_day)
                write_compare_cache(requested_day, payload)
                return True

            COMPARE_JOBS[requested_day] = COMPARE_EXECUTOR.submit(refresh)

    def get_trigger_baseline(self):
        try:
            with open(TRIGGER_BASELINE_PATH, encoding='utf-8') as baseline_file:
                self.send_json(200, json.load(baseline_file))
        except (FileNotFoundError, json.JSONDecodeError):
            self.send_json(503, {'error': 'trigger baseline unavailable'})

    def get_exchange_rate(self):
        with connect() as db:
            row = db.execute('''
              SELECT symbol, price_toman, source_date, source_time, fetched_at
              FROM exchange_rates WHERE symbol='USD' ORDER BY fetched_at DESC LIMIT 1
            ''').fetchone()
        if not row:
            return self.send_json(503, {'error': 'exchange rate unavailable'})
        self.send_json(200, {
            'symbol': row['symbol'],
            'priceToman': row['price_toman'],
            'sourceDate': row['source_date'],
            'sourceTime': row['source_time'],
            'fetchedAt': row['fetched_at'],
        })

    def get_inflation_latest(self):
        with connect() as db:
            payload = latest_inflation_payload(db)
        if payload is None:
            return self.send_json(503, {'error': 'inflation data unavailable'})
        self.send_json(200, payload, 'public, max-age=3600, stale-while-revalidate=86400')

    def get_market_benchmarks_latest(self):
        with connect() as db:
            payload = latest_market_benchmark_payload(db)
        if payload is None:
            return self.send_json(503, {'error': 'market benchmark data unavailable'})
        self.send_json(200, payload, 'public, max-age=3600, stale-while-revalidate=86400')

    def get_market_benchmarks_range(self, query):
        start_date = str((query.get('start') or [''])[0]).strip()
        end_date = str((query.get('end') or [''])[0]).strip()
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start_date) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', end_date) or start_date >= end_date:
            return self.send_json(400, {'error': 'valid start and end dates are required'})
        with connect() as db:
            payload = market_benchmark_range_payload(db, start_date, end_date)
        if payload is None:
            return self.send_json(404, {'error': 'benchmark range unavailable'})
        self.send_json(200, payload, 'public, max-age=900, stale-while-revalidate=3600')

    def get_risk_assessments(self):
        if not self.authorized():
            self.send_response(401)
            self.send_header('WWW-Authenticate', 'Basic realm="Rasad Admin"')
            self.end_headers()
            return
        with connect() as db:
            rows = db.execute('''
              SELECT id, name, phone, age, gender, score, profile_code,
                     profile_title, dimensions_json, created_at
              FROM risk_assessments ORDER BY created_at DESC LIMIT 5000
            ''').fetchall()
        self.send_json(200, {'rows': [dict(row) for row in rows]})

    def log_message(self, format, *args):
        return


if __name__ == '__main__':
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    connect().close()
    ThreadingHTTPServer(('127.0.0.1', API_PORT), Handler).serve_forever()
