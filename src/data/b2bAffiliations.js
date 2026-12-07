// A stake, common group and majority control are different pieces of evidence.
const disclosure = (from, to, share, instrument, control = false) => ({
  from, to, kind: control ? 'control' : 'stake', share,
  relationship: `سهامداری · ${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 }).format(share)}٪`,
  date: '2026-11-04', source: 'TSETMC', url: `https://cdn.tsetmc.com/api/Shareholder/${instrument}/20261104`,
})

const evidence = (from, to, kind, relationship, source, url, date) => ({ from, to, kind, relationship, source, url, date })
const parsian = 'https://www.linkedin.com/posts/ava-pars-re_%D8%A8%D9%87-%DA%AF%D8%B2%D8%A7%D8%B1%D8%B4-%D8%B1%D9%88%D8%A7%D8%A8%D8%B7-%D8%B9%D9%85%D9%88%D9%85%DB%8C-%DA%AF%D8%B1%D9%88%D9%87-%D9%85%D8%A7%D9%84%DB%8C-%D9%BE%D8%A7%D8%B1%D8%B3%DB%8C%D8%A7%D9%86-activity-7072459444768399360-m4Pn'
const karamad = 'https://www.linkedin.com/posts/karamad_%D9%BE%D8%B0%DB%8C%D8%B1%D9%87-%D9%86%D9%88%DB%8C%D8%B3%DB%8C-etf-%D8%AC%D8%AF%DB%8C%D8%AF-%D9%81%D8%B1%D8%A7%D8%A8%D9%88%D8%B1%D8%B3%DB%8C-%D8%AF%D8%B1-%D8%B1%D9%88%D8%B2-%D9%86%D8%AE%D8%B3%D8%AA-activity-7244712937880174593-5aTz'

export const publicAffiliations = [
  disclosure('گروه مالی ملت', 'تامین سرمایه بانک ملت', 78.509, '11129387075131725', true),
  disclosure('گروه مالی پارسیان', 'تامین سرمایه لوتوس پارسیان', 45.532, '59142194115401696'),
  disclosure('گروه مالی نماد غدیر', 'تامین سرمایه دماوند', 34.953, '60162288821230099'),
  disclosure('مادر تخصصی مالی و سرمایه گذاری سینا', 'تامین سرمایه دماوند', 35.005, '60162288821230099'),
  disclosure('صنایع پتروشیمی خلیج فارس', 'تامین سرمایه خلیج فارس', 45.006, '31400839654504249'),
  disclosure('گروه مالی پیشگامان سرمایه خلیج فارس', 'تامین سرمایه خلیج فارس', 21.578, '31400839654504249'),
  disclosure('بانک شهر', 'تامین سرمایه تمدن', 29.999, '63679592178109910'),
  disclosure('بانک توسعه صادرات ایران', 'تامین سرمایه تمدن', 24.999, '63679592178109910'),
  disclosure('گروه راهبران اقتصادی آرمان', 'تامین سرمایه تمدن', 22.999, '63679592178109910'),
  disclosure('سرمایه گذاری گروه مالی کیمیا مس ایرانیان', 'تامین سرمایه کیمیا', 50.992, '14825677919842501', true),
  disclosure('ملی صنایع مس ایران', 'تامین سرمایه کیمیا', 9, '14825677919842501'),
  disclosure('گروه مالی پارسیان', 'بیمه پارسیان', 20, '9481703061634967'),
  disclosure('سرمایه گذاری پارسیان', 'بیمه پارسیان', 10.099, '9481703061634967'),
  disclosure('گروه سرمایه گذاری تدبیر', 'بیمه پارسیان', 16.985, '9481703061634967'),
  disclosure('گروه سرمایه گذاری تدبیر', 'تامین سرمایه لوتوس پارسیان', 15.935, '59142194115401696'),
  disclosure('بانک اقتصاد نوین', 'تامین سرمایه نوین', 22.892, '25357135030606405'),
  disclosure('تامین آتیه درخشان نوین', 'تامین سرمایه نوین', 19.228, '25357135030606405'),
  disclosure('بانک سپه', 'گروه مدیریت سرمایه گذاری امید', 71.461, '52232388263291380', true),
  disclosure('بانک ملی ایران', 'سرمایه گذاری گروه توسعه ملی', 63.94, '48010225447410247', true),
  disclosure('سرمایه گذاری گروه توسعه ملی', 'سرمایه گذاری توسعه ملی', 58.733, '17528249960294496', true),
  disclosure('صندوق بازنشستگی کشوری', 'سرمایه گذاری صندوق بازنشستگی', 77.65, '37204371816016200', true),
  disclosure('فولاد مبارکه اصفهان', 'سرمایه گذاری توسعه توکا', 58.548, '48457557221009333', true),
  disclosure('سرمایه گذاری توکا فولاد', 'سرمایه گذاری توسعه توکا', 37.328, '48457557221009333'),
  disclosure('گروه مالی و اقتصادی دی', 'سرمایه گذاری بوعلی', 67.249, '28328710198554144', true),
  disclosure('بانک صادرات ایران', 'گروه سرمایه گذاری سپهر صادرات', 34.47, '114312662654155'),
  disclosure('سرمایه گذاری صبا میهن', 'گروه سرمایه گذاری سپهر صادرات', 25.196, '114312662654155'),
  evidence('ملی صنایع مس ایران', 'سرمایه گذاری گروه مالی کیمیا مس ایرانیان', 'control',
    'گزارش پرتفوی شرکت تابعه، منتشرشده با نماد فملی', 'کدال',
    'https://codal.ir/Reports/Decision.aspx?LetterSerial=OIMchQQQaQQQ22JddwkNdD9ZeMOOObOOOA%3d%3d&rt=2&let=8&ct=0&ft=-1', '2026-09-29'),
  evidence('ملی صنایع مس ایران', 'سرمایه گذاری گروه مالی کیمیا مس ایرانیان', 'control',
    'شرکت تابعه · مالکیت ۱۰۰٪ در تاریخ منبع', 'اظهار مدیرعامل به مس‌پرس',
    'https://tejaratgardan.ir/خلق-ارزش-افزوده-بالاتر-از-بازار-پول-با-ت/', '2020-12-29'),
  evidence('تامین سرمایه بانک ملت', 'کارگزاری بانک ملت', 'control',
    'شرکت فرعی · ۵۱٪ در گزارش', 'صورت‌های مالی تلفیقی تأمین سرمایه بانک ملت',
    'https://www.mellatib.ir/Upload/Modules/Contents/Financial%20Statement%20W%281%29.pdf'),
  evidence('گروه مالی پارسیان', 'بیمه پارسیان', 'group', 'عضو معرفی‌شده گروه',
    'اطلاعیه گروه پارسیان به نقل از بیمه اتکایی آوای پارس', parsian),
  evidence('گروه مالی پارسیان', 'تامین سرمایه لوتوس پارسیان', 'group', 'عضو معرفی‌شده گروه',
    'اطلاعیه گروه پارسیان به نقل از بیمه اتکایی آوای پارس', parsian),
  evidence('بانک پاسارگاد', 'تامین آتیه سرمایه انسانی پاسارگاد', 'control',
    'واحد تجاری فرعی در گزارش', 'گزارش مسئولیت اجتماعی بانک پاسارگاد · ۱۳۹۸',
    'https://csrrasaneh.ir/wp-content/uploads/2021/08/csr-1398-1.pdf'),
  evidence('گروه مالی پاسارگاد', 'بانک پاسارگاد', 'group',
    'عضو گروه مالی', 'معرفی گروه در سایت بیمه پاسارگاد',
    'https://www.insurancepasargad.com/pasargadinsurance/financial-group'),
  evidence('گروه مالی پاسارگاد', 'گروه خدمات بازار سرمایه پاسارگاد', 'group',
    'بازوی بازار سرمایه گروه', 'معرفی رسمی گروه خدمات بازار سرمایه پاسارگاد',
    'https://telegram.me/s/pasargadcapital?before=3275'),
  evidence('گروه خدمات بازار سرمایه پاسارگاد', 'مشاور سرمایه گذاری ساتراپ پاسارگاد', 'control',
    'شرکت زیرمجموعه', 'معرفی رسمی ساتراپ',
    'https://ir.linkedin.com/company/arzesh-pardaz-arian-investment-advisor-aaicco'),
  evidence('گروه مالی پیشگامان کارآمد', 'سبدگردان کارآمد', 'group',
    'عضو گروه و مؤسس مشترک صندوق کارآمد', 'اطلاعیه گروه مالی کارآمد', karamad, '2024-09-25'),
  evidence('گروه مالی پیشگامان کارآمد', 'کارگزاری کارآمد', 'group',
    'عضو گروه و مؤسس مشترک صندوق کارآمد', 'اطلاعیه گروه مالی کارآمد', karamad, '2024-09-25'),
  evidence('فولاد مبارکه اصفهان', 'سبدگردان آتیه توکا', 'group',
    'بازوی تخصصی مدیریت دارایی', 'گزارش مجمع سبدگردان آتیه توکا · ۸ اردیبهشت ۱۴۰۳',
    'https://www.linkedin.com/posts/atieh-tuka-asset-management_%D9%85%D8%AC%D9%85%D8%B9-%D8%B4%D8%B1%DA%A9%D8%AA-%D8%B3%D8%A8%D8%AF%DA%AF%D8%B1%D8%AF%D8%A7%D9%86-%D8%A2%D8%AA%DB%8C%D9%87-%D8%AA%D9%88%DA%A9%D8%A7-%D8%AF%D8%B1-%D8%AA%D8%A7%D8%B1%DB%8C%D8%AE-08-activity-7191420567864950784-uG2x', '2024-04-27'),
]

// TSETMC truncates this holder's registered name in the destination snapshots.
export const fundHolderCodes = {
  'name:صندوق سرمایه گذاری دراوراق ب .بادرآمدث .کارآمد': '7803396484851273',
}

// Abbreviated or truncated TSETMC holder labels, scoped to registered market maker funds.
export const marketMakerHolderNames = {
  '11306': ['حکمت ایر'],
  '11324': ['بهمن گست'],
  '11435': ['گروه گردشگری ایران'],
  '11553': ['ارزش آفرین ص.ب.ک'],
  '11655': ['پاداش پ.پ'],
}
