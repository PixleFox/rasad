import assert from 'node:assert/strict'
import test from 'node:test'
import { fundAffiliation, holderAffiliation, relationIndex, weeklyActivity } from '../src/lib/b2bIntelligence.js'
import { crossPurchaseObservations, matchCrossPurchases } from '../src/lib/b2bCrossPurchases.js'

const workspace = { entities: [], connections: [] }

test('holder and manager keywords find related funds without treating generic words or substrings as brands', () => {
  const index = relationIndex(workspace)
  const classify = (name, manager) => holderAffiliation(name, null, { manager }, index)
  const tak = 'BFMصندوق .س .ا.بازارگردانی تاک ترنج'
  assert.equal(classify(tak, 'شرکت مشاور سرمایه‌گذاری ترنج').status, 'keyword')
  assert.match(classify(tak, 'شرکت مشاور سرمایه‌گذاری ترنج').relationship, /«ترنج»/)
  assert.equal(classify('صندوق سرمایه‌گذاری اختصاصی بازارگردانی سینا', 'گروه مالی سینا').status, 'keyword')
  assert.equal(classify(tak, 'شرکت مشاور سرمایه‌گذاری تصمیم').status, 'unverified')
  assert.equal(classify('BFMصندوق اختصاصی بازارگردانی راد', 'سبدگردان رادین').status, 'unverified')
  assert.equal(classify('کارگزاری بانک خاورمیانه -سهامی خاص', 'تامین سرمایه طاووس خاورمیانه').status, 'keyword')
  assert.equal(classify('شرکت گروه مالی الگوریتم -سهامی عام', 'سبدگردان الگوریتم').status, 'keyword')
  const karoon = holderAffiliation('BFMصندوق .س .ا.بازارگردانی کارون', {
    name: 'گروه کاریزما', fund: 'اختصاصی بازارگردانی کارون', managerRegNo: '10646', managerLegalName: 'کارگزاری کاریزما',
  }, { manager: 'گروه کاریزما', managerRegNo: '10856', managerLegalName: 'سبدگردان کاریزما' }, index)
  assert.equal(karoon.status, 'keyword')
  assert.match(karoon.relationship, /مدیر صندوق دارنده.*کلیدواژه مشترک «کاریزما»/)
})

test('contact suggestions use the selected fund snapshot even when buying a different fund', () => {
  const target = { code: '1', symbol: 'هدف', category: 4, manager: 'مدیر هدف' }
  const other = { code: '2', symbol: 'رقیب', category: 4, manager: 'مدیر رقیب' }
  const market = {
    newest: 20261104,
    catalog: { funds: [target, other], holders: {
      buyer: { name: 'خریدار نمونه', kind: 'legal' },
      absent: { name: 'خریدار بدون گزارش', kind: 'legal' },
      missing: { name: 'خریدار با درصد نامشخص', kind: 'legal' },
    } },
    rows: ['buyer', 'absent', 'missing'].map((key) => [20261104, '2', key, 'up', 10, 20, 10]),
    holdings: [
      [20261104, '1', 'buyer', 'holding', null, 120, null, 2.751],
      [20261001, '1', 'buyer', 'holding', null, 100, null, 2],
      [20261104, '2', 'buyer', 'holding', null, 400, null, 8],
      [20261104, '1', 'missing', 'holding', null, null, null, null],
    ],
  }
  const rows = weeklyActivity(market, target, workspace, 7).rows
  assert.deepEqual(rows.find((r) => r.key === 'buyer').targetHolding, { date: 20261104, value: 120, ownership: 2.751 })
  assert.equal(rows.find((r) => r.key === 'buyer').candidate, true)
  assert.equal(rows.find((r) => r.key === 'absent').targetHolding, null)
  assert.deepEqual(rows.find((r) => r.key === 'missing').targetHolding, { date: 20261104, value: null, ownership: null })
  assert.equal(weeklyActivity(market, other, workspace, 7).rows.find((r) => r.key === 'buyer').targetHolding.ownership, 8)
})

test('documented group and ownership chains exclude known affiliates from unverified buyers', () => {
  const index = relationIndex(workspace)
  const cases = [
    ['شرکت ملی صنایع مس ایران -سهامی عام', 'تامین سرمایه کیمیا', 'internal'],
    ['شرکت بیمه پارسیان -سهامی عام', 'تامین سرمایه لوتوس پارسیان', 'group'],
    ['شرکت تامین آتیه سرمایه انسانی پاسارگاد-س .خ', 'مشاور سرمایه گذاری ساتراپ پاسارگاد', 'group'],
    ['بانک شهر', 'تامین سرمایه تمدن', 'related'],
  ]
  for (const [holder, manager, status] of cases) {
    const affiliation = fundAffiliation(holder, { manager }, index)
    assert.equal(affiliation.status, status)
    assert.ok(affiliation.chain.every((edge) => edge.url))
  }
  // Two minority stakes in the same investee do not make the investors one group.
  assert.equal(fundAffiliation('بانک شهر', { manager: 'بانک توسعه صادرات ایران' }, index).status, 'unverified')
})

test('observations keep the actual buyer and separate entries and holdings from purchase pairs', () => {
  const market = {
    catalog: {
      funds: [
        { code: '1', name: 'زرگر آزمایشی', manager: 'سبد گردان کارآمد' },
        { code: '2', name: 'آفاق آزمایشی', manager: 'سبدگردان آرمان آتی' },
      ],
      holders: {
        broker: { name: 'کارگزاری کارآمد', kind: 'legal' },
        arman: { name: 'صندوق سرمایه گذاری آفاق آزمایشی', kind: 'legal' },
      },
    },
    rows: [
      [20261103, '2', 'broker', 'up', 10, 20, 10],
      [20261104, '1', 'arman', 'up', 20, 30, 10],
      [20261104, '2', 'broker', 'enter', null, 20, 20],
      [20261104, '1', 'broker', 'up', 20, 30, 10],
    ],
    holdings: [
      [20261104, '2', 'broker', 'holding', null, 20],
      [20261104, '1', 'arman', 'holding', null, 30],
    ],
  }
  const report = crossPurchaseObservations(market, workspace)
  assert.equal(report.observed.length, 3)
  assert.equal(report.observed.find((leg) => leg.event === 'enter').amount, null)
  assert.equal(report.mutualHoldings.length, 1)
  const [pair] = matchCrossPurchases(report.observed, 1, 1)
  assert.equal(pair.gap, 1)
  assert.equal(matchCrossPurchases(report.observed, 0, 1).length, 0)
  assert.equal(matchCrossPurchases(report.observed, 1, 11).length, 0)
})

test('a private fund affiliation targets its instrument even when another fund has the same symbol', () => {
  const index = relationIndex({
    entities: [{ id: 1, kind: 'company', name: 'شرکت نمونه' }, { id: 2, kind: 'fund', name: 'نگین', market_ref: '100' }],
    connections: [{ source: 1, target: 2, label: 'صندوق وابسته' }],
  })
  const target = { code: '100', symbol: 'نگین', manager: 'مدیر اول' }
  const other = { ...target, code: '101', manager: 'مدیر دوم' }
  assert.equal(fundAffiliation('نمونه', target, index).chain[0].private, true)
  assert.equal(fundAffiliation('نمونه', other, index).status, 'unverified')
  assert.equal(fundAffiliation('نمونه', target, relationIndex(workspace)).status, 'unverified')
})
