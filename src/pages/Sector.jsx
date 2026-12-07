import FundCategoryPage from '../components/FundCategoryPage'
import { normalizeFundText, sectorGroup } from '../lib/fundGroups'

const sectorTabs = [
  { id: 'all', label: 'همه' },
  { id: 'financial', label: 'بانک و بیمه' },
  { id: 'petrochemical', label: 'شیمیایی و پترو' },
  { id: 'metals', label: 'فلزات' },
  { id: 'mining', label: 'معدنی' },
  { id: 'auto', label: 'خودرو' },
  { id: 'food', label: 'غذایی' },
  { id: 'cement', label: 'سیمان' },
  { id: 'pharma', label: 'دارویی' },
  { id: 'energy', label: 'انرژی' },
  { id: 'transport', label: 'حمل و نقل' },
  {
    id: 'multiSymbol',
    label: 'چندنمادی',
    filter: (fund) => new Set((fund.marketInstruments || []).map((item) => normalizeFundText(item.symbol))).size > 1,
  },
  { id: 'unknown', label: 'نامشخص' },
]

const patchSectorRow = (fund) => {
  const name = normalizeFundText(fund.name)
  if (!fund.symbol && name.includes('صنایع تمدن')) {
    return { ...fund, symbol: 'دلتا' }
  }
  return fund
}

export default function Sector() {
  return (
    <FundCategoryPage
      typeId={21}
      routePath="/funds/sector"
      badge="صندوق‌های بخشی"
      accentColor="#00FF9D"
      title="صندوق‌های"
      highlight="بخشی"
      subtitle="تمرکز بر یک صنعت خاص — فولاد، پتروشیمی، دارو و ..."
      floatAsset="/assets/Purple-planet.png"
      footnote="هویت، نماد و فهرست صندوق‌ها: TSE · NAV و دارایی: فیپیران · شاخص رصد امتیاز اختصاصی ۱۰ تا ۱۰۰ است."
      groupTabs={sectorTabs}
      getRowGroup={sectorGroup}
      patchRow={patchSectorRow}
    />
  )
}
