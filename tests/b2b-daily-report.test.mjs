import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyAmountTotals, dailyFundRate, dailyHolderRows } from '../src/lib/b2bDailyReport.js'

test('daily rates prefer a current declaration and fall back to realized monthly return for forecasts or expired rates', () => {
  const fund = { regNo: '1', returns: { monthly: 3 }, returnDate: '2026-11-08' }
  const source = 'https://example.com/rates'
  const audit = { checkedAt: '2026-11-06', rates: { 1: [40, source, 'نرخ اعلامی'] } }
  const declared = dailyFundRate(fund, audit, '2026-11-09')
  assert.equal(declared.kind, 'اعلامی')
  assert.equal(declared.value, 40)
  assert.equal(declared.source, source)
  for (const alternative of [{ ...audit, rates: { 1: [40, source, 'پیش‌بینی آبان'] } }, { ...audit, checkedAt: '2026-09-30' }]) {
    const rate = dailyFundRate(fund, alternative, '2026-11-09')
    assert.equal(rate.kind, 'ماهانه سالانه‌شده')
    assert.ok(rate.value > 43 && rate.value < 44)
  }
  assert.equal(dailyFundRate({ regNo: '2' }, audit, '2026-11-09'), null)
})

test('daily report keeps separate purchase, sale and list observations for the selected day', () => {
  const fund = { code: 'fund', symbol: 'آزمون', manager: 'مدیر آزمایشی', category: 4 }
  const market = { catalog: { funds: [fund], holders: {
    buyer: { name: 'مدیر آزمایشی', kind: 'legal' }, seller: { name: 'فروشنده نمونه', kind: 'legal' },
    entrant: { name: 'دارنده آزمایشی', kind: 'legal' }, individual: { name: 'شخص حقیقی', kind: 'individual' },
  } }, rows: [
    [20261108, fund.code, 'buyer', 'up', 20, 40, 20],
    [20261108, fund.code, 'seller', 'down', 25, 10, -15],
    [20261108, fund.code, 'entrant', 'enter', null, 100, null],
    [20261108, fund.code, 'seller', 'exit', 60, null, null],
    [20261108, fund.code, 'buyer', 'percent', 40, 40, 0],
    [20261108, fund.code, 'individual', 'up', 20, 40, 20],
    [20261107, fund.code, 'buyer', 'up', 10, 20, 10],
  ] }
  const rows = dailyHolderRows(market, { entities: [], connections: [] }, 20261108, null, '2026-11-09')
  assert.deepEqual(rows.map(({ event, amount, holdingValue }) => [event, amount, holdingValue]),
    [['up', 20, null], ['down', 15, null], ['enter', null, 100], ['exit', null, 60]])
  assert.deepEqual(rows.map((row) => row.signedAmount), [20, -15, 100, -60])
  assert.deepEqual(dailyAmountTotals(rows), { positive: 120, negative: -75, net: 45 })
  assert.deepEqual(dailyAmountTotals(rows.filter((row) => row.event === 'down' || row.event === 'exit')),
    { positive: 0, negative: -75, net: -75 })
  assert.equal(rows[0].affiliation.status, 'internal')
  assert.equal(rows[1].affiliation.status, 'unverified')
})

test('market maker holders match the registered fund by name and show shared managers', () => {
  const radan = { code: '1', symbol: 'رادان', manager: 'سبد گردان راد' }
  const other = { code: '2', symbol: 'دیگر', manager: 'سبدگردان دیگر' }
  const rad = { name: 'اختصاصی بازارگردانی راد', regNo: '12381', manager: 'سبدگردان راد' }
  const catalog = {
    funds: [radan, other],
    marketMakers: [rad],
    holders: {
      full: { kind: 'legal', name: 'BFMصندوق سرمایه گذاری اختصاصی بازارگردانی راد' },
      short: { kind: 'legal', name: 'BFMصندوق .س .ا.ب .راد' },
    },
  }
  const date = 20261108
  const market = { catalog, rows: [[date, '1', 'full', 'up'], [date, '1', 'short', 'up'], [date, '2', 'full', 'up']] }
  const report = () => dailyHolderRows(market, { entities: [], connections: [] }, date, null, '2026-11-09')
  const rows = report()
  assert.deepEqual(rows.map((row) => row.affiliation.status), ['internal', 'internal', 'unverified'])
  assert.ok(rows[0].affiliation.sharedManager)
  assert.match(rows[0].affiliation.relationship, /مدیر مشترک/)
  catalog.marketMakers.push({ ...rad, regNo: 'different', manager: other.manager })
  assert.deepEqual(report().map((row) => row.affiliation.status), ['keyword', 'keyword', 'unverified'])
})

test('renamed makers resolve by fund registration and manager groups do not imply a shared legal manager', () => {
  const date = 20261108
  const tak = { kind: 'legal', name: 'BFMصندوق .س .ا.بازارگردانی تاک ترنج' }
  const market = {
    catalog: {
      funds: [
        { code: '1', symbol: 'زیتون', manager: 'گروه ترنج', managerRegNo: '11319' },
        { code: '2', symbol: 'صندوق آزمایشی', manager: 'گروه ترنج', managerRegNo: 'other' },
      ],
      holders: { tak },
      marketMakers: [{ regNo: '11759', name: 'اختصاصی بازارگردانی تاک دانا', manager: 'گروه ترنج', managerRegNo: '11319' }],
      marketMakerDirectory: [{ regNo: '11759', name: 'اختصاصی بازارگردانی تاک ترنج', dataDate: '2026-11-06' }],
    },
    rows: [[date, '1', 'tak', 'up'], [date, '2', 'tak', 'up']],
  }
  const rows = dailyHolderRows(market, { entities: [], connections: [] }, date, null, '2026-11-09')
  assert.equal(rows[0].affiliation.sharedManager, true)
  assert.match(rows[0].affiliation.relationship, /تاک ترنج/)
  assert.equal(rows[1].affiliation.status, 'keyword')
  assert.equal(rows[1].affiliation.sharedManager, undefined)
})
