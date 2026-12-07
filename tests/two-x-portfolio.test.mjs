import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTwoXPortfolio, twoXPortfolioPage } from '../src/lib/twoXPortfolio.js'

const holding = (symbol, assetPct, quantity = 20, marketValue = 100) => ({ symbol, name: symbol, assetPct, quantity, marketValue })
const report = (reportEndDate, holdings, extras = {}) => ({ fundId: '12433', status: 'ok', reportEndDate, holdings, ...extras })

test('selects only 12433, orders by weight and compares with an older valid report', () => {
  const current = report('1405/07/30', [holding('ب', 2), holding('فملي', 15)], { stockAssetPct: 97 })
  const previous = report('1405/06/31', [holding('فملی', 10), holding('ج', 3)])
  const result = buildTwoXPortfolio({
    rows: [{ ...current, fundId: '12345' }, current],
    previousDistinctRows: [current],
    previousRows: [previous],
  })
  assert.equal(twoXPortfolioPage.title, 'پورتفوی صندوق دو ایکس')
  assert.equal(result.report, current)
  assert.equal(result.previousReport, previous)
  assert.equal(result.holdings[0].delta, 5)
  assert.equal(result.holdings[1].change, 'added')
  assert.equal(result.exits[0].delta, -3)
  assert.equal(result.topFiveWeight, 17)
  assert.equal(result.otherWeight, 3)
})

test('does not display bad reports, same-date comparisons or missing values as zero', () => {
  const current = report('1405/07/30', [holding('فملی', null, null, null)])
  assert.equal(buildTwoXPortfolio({ rows: [{ ...current, status: 'review' }] }), null)
  const result = buildTwoXPortfolio({ rows: [current], previousRows: [current] })
  assert.equal(result.previousReport, undefined)
  assert.equal(result.holdings[0].delta, null)
  assert.equal(result.holdings[0].marketValue, null)
  assert.equal(result.otherWeight, null)
})
