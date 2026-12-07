// Dated public disclosures. Positions describe the cited report, not authority to negotiate.
const link = (label, url) => ({ label, url })
const people = (date, url, members) => members.map(([name, role]) => ({ name, role, date, url }))
const related = (name, relationship, url) => ({ name, relationship, url })
const copperBoard = 'https://www.codal.ir/DownloadFile.aspx?hs=9VimVIfhgOOObOOOeFClmAbfH7YQ%3d%3d&ft=1005&let=19'
const asiaBoard = 'https://khabarfarsi.com/u/246258390'
const mehanBoard = 'https://petrochemiha.ir/ترکیب-جدید-هیئتمدیره-ومهان-ثبت-شد/'
const mehanSubs = 'https://mehanfdg.ir/subsidiaries/'
const ruralReport = 'https://www.agah.news/news/281708/detail'

export const companyProfiles = [
  {
    names: ['موسسه صندوق بیمه اجتماعی روستائیان وعشایر', 'صندوق بیمه اجتماعی کشاورزان روستاییان و عشایر'],
    links: [link('وب‌سایت صندوق', 'https://www.roostaa.ir/'), link('اساسنامه و اختیارات هیئت‌مدیره', 'https://www.irancodify.com/b/fe1a82b2-93a6-47bf-be67-bc3bd5458f0b'), link('گزارش مدیرعامل درباره پرتفوی و شرکت‌ها', ruralReport)],
    people: people('گزارش عمومی ۱۴۰۵', ruralReport, [['حامد قادرمرزی', 'مدیرعامل در گزارش']]),
    companies: [related('مجتمع فولاد خراسان', 'سرمایه‌پذیر · ۳۷٪ طبق گزارش مدیرعامل', ruralReport)],
  },
  {
    names: ['بیمه آسیا'],
    links: [link('شناسنامه نماد آسیا', 'https://fundai.ir/company/asia/profile'), link('اطلاعیه ترکیب هیئت‌مدیره در کدال', 'https://www.codal.ir/DownloadFile.aspx?hs=7AxiyoWvL4bQQQaQQQY1IqJg7xEw%3d%3d&ft=1005&let=19')],
    people: people('گزارش عمومی ۱۴۰۵', asiaBoard, [['مجتبی حیدری', 'مدیرعامل و نایب‌رئیس هیئت‌مدیره'], ['محمدرضا عربی مزرعه شاهی', 'عضو هیئت‌مدیره'], ['فرامرز خجیر انگاسی', 'عضو هیئت‌مدیره'], ['نادر حسن‌زاده', 'عضو هیئت‌مدیره'], ['عبدالحسین مهدوی', 'عضو هیئت‌مدیره']]),
    companies: [],
  },
  {
    names: ['گروه توسعه مالی مهرآیندگان'],
    links: [link('وب‌سایت رسمی مهرآیندگان', 'https://mehanfdg.ir/'), link('فهرست رسمی شرکت‌های تابعه', mehanSubs), link('معرفی ترکیب هیئت‌مدیره', 'https://khabarfarsi.com/u/253300092')],
    people: people('مجمع تیر ۱۴۰۵', 'https://khabarfarsi.com/u/253300092', [['محمدمهدی مؤمن‌زاده', 'مدیرعامل در گزارش مجمع']]),
    companies: [
      related('شرکت کارگزاری خبرگان سهام', 'شرکت تابعه', mehanSubs),
      related('شرکت توسعه آرمان مهان', 'شرکت تابعه', mehanSubs),
      related('شرکت واسپاری صنعت نفت آیندگان', 'شرکت تابعه', mehanSubs),
      ...['توسعه نفت و گاز صبا کارون', 'مجتمع صنعتی نفت و گاز صبا جم کنگان', 'تلاش گستران آینده', 'توسعه نفت و گاز شایستگان اهداف', 'توسعه نفت مروارید پیشکسوتان پارس دارخوین']
        .map((name) => related(name, 'عضو حقوقی هیئت‌مدیره · ثبت شهریور ۱۴۰۵', mehanBoard)),
    ],
  },
  {
    names: ['سرمایه گذاری سپه'],
    links: [link('مشخصات شرکت و راه ارتباط', 'https://www.shakhesban.com/markets/bond/%D9%88%D8%B3%D9%BE%D9%87/specification'), link('ترکیب سهامداران وسپه', 'https://companiesmc.ir/company/%D9%88%D8%B3%D9%BE%D9%87/shareholders/'), link('اطلاعیه‌های وسپه در کدال', 'https://www.codal.ir/ReportList.aspx?search&Symbol=%D9%88%D8%B3%D9%BE%D9%87')],
    people: people('گزارش تغییر نماینده وسپه', 'https://khabarfarsi.com/tags2/EqglmzU%3D/%D9%88%D8%B3%D9%BE%D9%87', [['احد علیخانی', 'نماینده سرمایه‌گذاری سپه در هیئت‌مدیره گل‌گهر']]),
    companies: [related('گروه مدیریت سرمایه‌گذاری امید', 'سهامدار عمده وسپه', 'https://fundai.ir/company/vomid'), related('معدنی و صنعتی گل‌گهر', 'دارای نماینده وسپه در هیئت‌مدیره', 'https://khabarfarsi.com/tags2/EqglmzU%3D/%D9%88%D8%B3%D9%BE%D9%87')],
  },
  {
    names: ['ملی صنایع مس ایران'],
    links: [link('شناسنامه نماد فملی', 'https://fundai.ir/company/femely/profile'), link('اطلاعیه هیئت‌مدیره در کدال', copperBoard), link('گزارش‌های تلفیقی و اطلاعیه‌ها', 'https://arabic.shakhesban.com/markets/stock/%D9%81%D9%85%D9%84%DB%8C')],
    people: people('۲۸ تیر ۱۴۰۵', copperBoard, [['محمدرضا فرزین', 'رئیس هیئت‌مدیره'], ['سیدمصطفی فیض اردکانی', 'مدیرعامل و نایب‌رئیس هیئت‌مدیره'], ['شهریار متوکل', 'عضو هیئت‌مدیره'], ['مهرداد محقق‌زاده', 'عضو هیئت‌مدیره'], ['حسین احمدی کاظم‌آبادی', 'عضو هیئت‌مدیره به نمایندگی از سرمایه‌گذاری استان ایلام']]),
    companies: [related('گروه مالی کیمیا مس ایرانیان', 'شرکت مرتبط در افشاهای فملی', 'https://arabic.shakhesban.com/markets/stock/%D9%81%D9%85%D9%84%DB%8C')],
  },
]
