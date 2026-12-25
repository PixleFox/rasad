import json, sqlite3, sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from datetime import date
from commodity_bubble_quotes import ensure_pair_schema, observation, read_observations

TODAY = date(2026,12,21)
PRICE={'closingPriceInfo':{'dEven':20261221,'finalLastDate':20261221,'lastHEven':175931,'pDrCotVal':12819,'zTotTran':221}}
NAV={'etf':{'deven':20261221,'hEven':175909,'pRedTran':12815}}

class Quotes(unittest.TestCase):
    def test_verified_zariran(self):
        q=observation(PRICE,NAV,TODAY)
        self.assertAlmostEqual(q['marketBubble'],0.0312134217713711)
        self.assertEqual(q['marketPriceTime'],'17:59:31')
        self.assertEqual(q['marketNavTime'],'17:59:09')
        self.assertEqual(q['marketNavDate'],'2026-12-21')
    def test_no_cross_date_inputs_or_zero(self):
        wrong={'etf':{**NAV['etf'],'deven':20261220}}
        q=observation(PRICE,wrong,TODAY)
        self.assertEqual(q['marketBubbleStatus'],'different_dates')
        self.assertIsNone(q['marketBubble'])
        self.assertEqual(q['marketRedemptionNav'],12815)
        self.assertIsNone(observation(PRICE,{'etf':{'deven':20261221,'pRedTran':0}},TODAY)['marketRedemptionNav'])
    def test_reject_halted_empty_and_future(self):
        quiet={'closingPriceInfo':{**PRICE['closingPriceInfo'],'zTotTran':0}}
        self.assertIsNone(observation(quiet,NAV,TODAY)['marketPrice'])
        late={'etf':{**NAV['etf'],'deven':20261222}}
        self.assertIsNone(observation(PRICE,late,TODAY)['marketRedemptionNav'])
        self.assertIsNone(observation(None,None,TODAY)['marketBubble'])
    def test_one_stored_batch_never_joins_symbols_and_ignores_fetch_date(self):
        with sqlite3.connect(':memory:') as db:
            db.row_factory=sqlite3.Row
            ensure_pair_schema(db)
            db.executescript("""
                CREATE TABLE fund_master (fund_id TEXT, ins_code TEXT);
                CREATE TABLE fund_tsetmc_daily (
                    fund_id TEXT, observation_date TEXT, market_price REAL,
                    trade_count INTEGER, trade_volume REAL
                );
                CREATE TABLE fipiran_snapshots (snapshot_date TEXT, items_json TEXT);
            """)
            db.execute('CREATE TABLE source_http_cache (source_key TEXT, request_path TEXT, payload_json TEXT, fetched_at TEXT)')
            db.executemany('INSERT INTO source_http_cache VALUES (?,?,?,?)',[
                ('tsetmc','ClosingPrice/GetClosingPriceInfo/12345',json.dumps(PRICE),'2026-12-23'),
                ('tsetmc','Fund/GetETFByInsCode/12345',json.dumps(NAV),'2026-12-23'),
                ('tsetmc','ClosingPrice/GetClosingPriceInfo/54321',json.dumps(PRICE),'2026-12-23'),
            ])
            results=read_observations(db,['12345','54321'],TODAY)
            self.assertEqual(results['12345']['marketNavDate'],'2026-12-21')
            self.assertIsNone(results['54321']['marketBubble'])
class SourceRegressions(unittest.TestCase):
    def test_ime_close_uses_trade_day_not_prior_settlement_day(self):
        from datetime import datetime, timezone
        from update_ime_gold_prices import price_observation
        row={'LastTradedPrice':31700100,'LastTradedPriceTime':'17:59:59',
             'LastUpdate':'2026-12-21T18:00:00.657',
             'LastSettlementPrice':32175421,'LastSettlementPricePersianDate':'1405/09/29',
             'TradesCount':3050}
        now=datetime(2026,12,21,15,tzinfo=timezone.utc)
        self.assertEqual(price_observation(row,now),(31700100,'last_trade','1405/09/30','2026-12-21T17:59:59+03:30'))
        self.assertEqual(price_observation({**row,'TradesCount':0},now),(32175421,'settlement','1405/09/29',None))

    def test_tgju_clock_does_not_capture_a_date_from_a_different_cell(self):
        from update_exchange_rate import tgju_quote_clock
        page='<td>زمان ثبت آخرین نرخ</td><td class="text-left">۱۳:۵۹:۳۲</td><td>1405/09/23</td>'
        self.assertEqual(tgju_quote_clock(page.encode()),(None,'13:59:32'))

    def test_incomplete_tsetmc_upstream_retains_original_payload_and_time(self):
        from datetime import datetime, timezone
        from unittest.mock import MagicMock, patch
        from source_gateway import refresh_from_upstream
        path='ClosingPrice/GetClosingPriceInfo/12345'
        old={'closingPriceInfo':{'dEven':20261221,'pDrCotVal':12819}}
        cached={'payload_json':json.dumps(old),'fetched_at':'2026-12-21T14:29:50Z'}
        db=MagicMock()
        with patch('source_gateway.urllib.request.urlopen'), patch('source_gateway.read_json_response',return_value={}):
            result=refresh_from_upstream(db,path,cached,datetime(2026,12,21,15,tzinfo=timezone.utc),30)
        self.assertEqual(result,(old,cached['fetched_at'],'stale-cache'))
        db.execute.assert_not_called()

    def test_yas_shared_codal_notice_never_selects_another_class(self):
        from codal_gold_portfolio import CodalPortfolioError, extract_excel_download_url
        def row(label,key):
            return f"<tr><td>{label}</td><td><img src='Xlsx.gif'></td><td><a onclick=\"window.open(&#39;DownloadFile.aspx?id={key}&#39;)\">a</a></td></tr>"
        gold=row('صورت وضعیت 1405/08/30','rP9')
        yas=row('صورت وضعیت 1405/08/30 (یاس)','595')
        self.assertTrue(extract_excel_download_url(gold+yas,'یاس',True,0,True).endswith('id=595'))
        self.assertTrue(extract_excel_download_url(gold+yas,'یاس',True,1).endswith('id=595'))
        with self.assertRaises(CodalPortfolioError):
            extract_excel_download_url(gold,'یاس',True,0,True)
        with self.assertRaises(CodalPortfolioError):
            extract_excel_download_url(gold+yas+row('گزارش (یاس)','other'),'یاس',True,0,True)


if __name__=='__main__':
    unittest.main()
