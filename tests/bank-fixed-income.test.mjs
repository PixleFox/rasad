import test from 'node:test'
import assert from 'node:assert/strict'
import { annualizeMonthly, bankFundRows, currentAnnouncement, sortBankFunds, BANK_PAGE_TITLE } from '../src/lib/bankFixedIncome.js'

test('exact requested title', () => assert.equal(BANK_PAGE_TITLE, 'بالاترین سود صندوق سرمایه گذاری بانکها'))
test('monthly distributions versus compounding', () => {
  const { simple, compound } = annualizeMonthly(2.5, true)
  assert.equal(simple, 30)
  assert.ok(Math.abs(compound - 34.4888824246) < 0.000001)
  assert.equal(annualizeMonthly(2.5, false).simple, null)
})
test('missing and invalid data never become zero rates', () => {
  for (const value of [null, undefined, '', false, NaN, -100]) assert.equal(annualizeMonthly(value, true).compound, null)
})
test('membership uses IDs, excludes non-fixed-income and stale performance', () => {
  const inputs = [
    { regNo:'11014', name:'اندوخته ملت', fundType:4, date:'2026-11-08', monthlyEfficiency:2.5, dividendIntervalPeriod:1 },
    { regNo:'999', name:'بانک ساختگی', manager:'بانک ملت', fundType:4 },
    { regNo:'10895', name:'طلا', fundType:5 },
    { regNo:'11075', name:'اوج ملت', fundType:4, date:'2026-09-01', monthlyEfficiency:3 },
  ]
  const rows=bankFundRows(inputs, {}, '2026-11-08')
  assert.equal(rows.length, 2)
  assert.equal(rows[0].simple, 30)
  assert.equal(rows[1].compound, null)
  assert.equal(rows[1].annualReturn, null)
})
test('rate announcements expire and preserve forecasts', () => {
  const audit={checkedAt:'2026-11-06',rates:{'11014':[36,'https://example.org','پیش‌بینی مؤثر سالانه آبان']}}
  assert.equal(currentAnnouncement(audit,'11014','2026-11-08').forecast,true)
  assert.equal(currentAnnouncement(audit,'11014','2026-11-23'),null)
  assert.equal(currentAnnouncement(audit,'11014','2026-12-20'),null)
  assert.equal(currentAnnouncement(audit,'11014','2026-11-01'),null)
})
test('descending order is numeric and nulls stay last in either direction', () => {
  const rows=[{name:'الف',compound:null},{name:'ب',compound:9},{name:'ج',compound:40}]
  assert.deepEqual(sortBankFunds(rows).map(x=>x.compound),[40,9,null])
  assert.deepEqual(sortBankFunds(rows,'compound','asc').map(x=>x.compound),[9,40,null])
})
test('new funds do not show an unavailable one-year return as zero', () => {
  const rows=bankFundRows([{regNo:'12558',fundType:4,date:'2026-11-08',initiationDate:'2026-09-01',annualEfficiency:0}],{},'2026-11-08')
  assert.equal(rows[0].annualReturn,null)
})
