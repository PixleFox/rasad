# Baseline معماری داده و API رصد — ۲۰۲۶-۰۸-۰۸

این سند نقطه شروع فاز پایدارسازی است. اندازه‌گیری‌ها در تاریخ ۲۰۲۶-۰۸-۰۸ و بدون تغییر production انجام شده‌اند.

## دسترسی و تطابق نسخه

- میزبان فعال: `87.107.165.210`
- SSH: کاربر `root`، پورت `9011`، احراز هویت password-flow
- hostname: `irvm-245480`
- مسیر runtime/API: `/opt/rasad`
- مسیر frontend: `/var/www/html`
- `nginx -t`: موفق
- hash پنج فایل اصلی runtime با نسخه محلی دقیقاً برابر است:
  - `fipiran_store.py`
  - `leads_api.py`
  - `update_fipiran_data.py`
  - `update_exchange_rate.py`
  - `update_trigger_baseline.py`

## وضعیت Git پیش از تغییرات معماری

- branch: `master`
- HEAD: `dfe401d450ca4b45fc9e04ee7f35339abe4382a4`
- `origin/master`: `cbdba833327a594ed62b3580a6dd66ded60c8147`
- branch محلی ۶ commit عقب‌تر از `origin/master` است.
- ۴۲ فایل tracked تغییرکرده‌اند: ۴٬۱۱۲ خط اضافه و ۹۸۰ خط حذف.
- ۲۴ فایل/مسیر untracked وجود دارد.
- فایل‌های `key`، `key.pub`، `.env*`، `dist`، `node_modules` و outputs در ignore قرار دارند.
- هیچ‌یک از تغییرات موجود در این فاز بازنویسی، stage یا commit نشده‌اند.

## منابع سیستم production

| شاخص | مقدار baseline |
|---|---:|
| uptime | ۲۰ روز و ۱۹ ساعت |
| load average | `0.03 / 0.01 / 0.00` |
| RAM | ۳٫۸ GiB total، حدود ۳٫۱ GiB available |
| Swap | ندارد |
| Disk root | ۲۰GB total، ۹٫۱GB used، ۹٫۶GB free |
| nginx | active، صفر restart |
| rasad-leads | active، ۳ restart |
| rasad-leads memory | حدود ۳۹۹ MiB |
| rasad-leads tasks | ۱ |

## دیتابیس production

- مسیر: `/var/lib/rasad/leads.db`
- اندازه: `697,372,672` بایت، حدود ۶۶۵ MiB
- مالک: `www-data:www-data`
- mode: `0644`
- journal mode: `WAL`
- `PRAGMA integrity_check`: `ok`
- WAL هنگام نمونه‌برداری خالی بود.

| جدول | تعداد ردیف |
|---|---:|
| `fipiran_snapshots` | ۱٬۶۵۹ |
| `fipiran_fund_registry` | ۵۸۲ |
| `tsetmc_quality_cache` | ۲۹۴ |
| `gold_portfolio_snapshots` | ۳۸ |
| `ime_gold_prices` | ۱۲ |
| `gold_market_prices` | ۴ |
| `exchange_rates` | ۳ |
| `export_users` | ۴ |
| `export_events` | ۹ |
| `risk_assessments` | ۱۰ |

نکته: permission فعلی دیتابیس امکان خواندن فایل را برای همه کاربران محلی سرور می‌دهد و داده بازار و PII در یک فایل قرار دارند.

## زمان‌بندی‌های فعال

- Fipiran: ساعت‌های ۰۰:۰۰، ۰۹:۰۰ و ۱۴:۰۰ تهران؛ refresh هفت روز اخیر
- نرخ ارز: ساعت‌های ۰۲:۰۰، ۱۱:۰۰ و ۱۸:۰۰
- trigger baseline: ساعت ۰۷:۴۵
- IME: روزانه ساعت ۱۵:۳۰ UTC
- Codal portfolio: بررسی روزانه ساعت ۰۶:۳۵ UTC و اجرای واقعی در روز دوم ماه جلالی

## baseline API عمومی

### `/api/funds/compare?date=2026-08-08`

پنج اندازه‌گیری متوالی:

| تلاش | TTFB | زمان کل | حجم خام |
|---:|---:|---:|---:|
| ۱ | ۳٫۳۰۶s | ۳٫۸۸۸s | ۷۶۳٬۷۲۶ B |
| ۲ | ۲٫۰۹۸s | ۲٫۶۳۷s | ۷۶۳٬۷۲۶ B |
| ۳ | ۲٫۰۴۱s | ۲٫۸۸۲s | ۷۶۳٬۷۲۶ B |
| ۴ | ۱٫۹۳۳s | ۲٫۶۴۷s | ۷۶۳٬۷۲۶ B |
| ۵ | ۲٫۰۶۴s | ۲٫۵۰۶s | ۷۶۳٬۷۲۶ B |

- حجم انتقال با compression: `101,520` بایت
- requested date: `2026-08-08`
- base date: `2026-08-08`
- fetched at: `2026-08-08T14:00:06.334113+00:00`

### وضعیت completeness

- تعداد صندوق‌ها: ۵۸۲
- هویت یکتا: ۵۸۲
- ردیف duplicate بر اساس identity: صفر
- گروه نام یکسان با identity متفاوت: ۱۰
- تاریخ داده صندوق‌ها:
  - ۴۶۱ صندوق: `2026-08-08`
  - ۱۰۹ صندوق: `2026-07-14`
  - ۷ صندوق: `2026-07-27`
  - ۱ صندوق: `2026-07-20`
  - ۱ صندوق: `2026-06-21`
  - ۱ صندوق: `2026-06-26`
  - ۲ صندوق: بدون observation در پنجره فعلی

### endpointهای جانبی

| endpoint | TTFB | اندازه | freshness |
|---|---:|---:|---|
| `/api/exchange-rate` | ۰٫۱۶۲s | ۱۴۱ B | `2026-08-04T09:52:52Z` |
| `/api/gold-portfolios/latest` | ۰٫۱۹۰s | ۱۵٬۷۸۹ B | `2026-08-04T16:28:31Z` |
| `/api/gold-underlying-bubbles` | ۰٫۲۱۰s | ۱٬۵۴۲ B | چند منبع مستقل |

Gold portfolio شامل ۳۸ صندوق است: ۳۵ ردیف `ok` و ۳ ردیف `review`.

## baseline بار TSETMC در فرانت

- ETF قابل استفاده در Live Flow: ۳۱۰
- درخواست هر refresh صفحه Live Flow: ۶۲۰
- interval: ۱۰ ثانیه
- حداکثر fan-out هر کاربر: حدود ۳٬۷۲۰ درخواست در دقیقه
- ETF درآمد ثابت: ۸۹؛ مسیر quality در اولین بارگذاری می‌تواند حدود ۵۳۴ درخواست TSETMC بسازد.
- در نمونه ۱۰٬۰۰۰ درخواست اخیر nginx، ۴۴ پاسخ HTTP 500 ثبت شد؛ همه متعلق به چهار `ClosingPrice/GetClosingPriceInfo` مشخص TSETMC و هرکدام ۱۱ بار تکرار شده بودند.

## cache و nginx

- nginx برای `/tsetmc/` دارای proxy cache چهار دقیقه‌ای است.
- مسیر live جداگانه cache را bypass می‌کند.
- `/api/` مستقیماً به `127.0.0.1:8787` proxy می‌شود.
- API در application header عمومی `Cache-Control: no-store` برمی‌گرداند.
- gzip در nginx روشن است، ولی فهرست توسعه‌یافته MIMEها در config اصلی comment شده؛ compression عمومی احتمالاً در لایه CDN نیز انجام می‌شود.

## backup و بازیابی

- ۲۶ backup frontend در `/var/backups/rasad` وجود دارد.
- حجم مجموع backupهای frontend حدود ۲٫۶GB است.
- در این بررسی فقط backupهای frontend در مسیر فوق تأیید شدند؛ backup زمان‌بندی‌شده دیتابیس و restore drill هنوز اثبات نشده‌اند.

## تست محلی

- Python: `3.11.1`
- Node سیستم: `18.18.2`
- Node bundled: `24.14.0`
- ۲۴ تست کشف شد؛ نتیجه `OK` با ۷ تست skip.
- تست‌های موجود عمدتاً مسیر gold/Codal/IME را پوشش می‌دهند و برای compare API، completeness و failure recovery پوشش مستقل کافی وجود ندارد.

## معیار مقایسه مراحل بعدی

پس از هر مرحله حداقل این موارد دوباره اندازه‌گیری می‌شوند:

1. تعداد کل صندوق‌ها، identityهای یکتا و توزیع `dataDate`
2. TTFB و حجم `/api/funds/compare`
3. تعداد requestهای صفحات ranking، fixed-income، fund detail و live-flow
4. freshness همه collectorها
5. restart و memory سرویس API
6. HTTP 5xx در nginx
7. integrity و اندازه دیتابیس
8. موفقیت backup و restore
