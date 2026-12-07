import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blackScholesPrice,
  coveredCallMetrics,
  impliedVolatility,
  intrinsicValue,
  liquidityInfo,
  longCallMetrics,
  longPutMetrics,
  moneyness,
  normalizeOptionRows,
  probabilityBeyond,
} from '../src/lib/options.js'

const row = {
  spot: 52400,
  strike: 56000,
  contractSize: 1000,
  callAsk: 3000,
  callBid: 2850,
  putAsk: 1700,
  putBid: 1600,
}

test('long call uses ask price and calculates expiry result', () => {
  const result = longCallMetrics(row, 1, 65000)
  assert.equal(result.cost, 3_000_000)
  assert.equal(result.breakeven, 59000)
  assert.equal(result.profit, 6_000_000)
  assert.equal(result.maxLoss, 3_000_000)
})

test('long put uses ask price and has limited loss', () => {
  const result = longPutMetrics(row, 2, 45000)
  assert.equal(result.cost, 3_400_000)
  assert.equal(result.breakeven, 54300)
  assert.equal(result.profit, 18_600_000)
})

test('covered call uses executable bid and only full contracts', () => {
  const result = coveredCallMetrics(row, 2500, 70000)
  assert.equal(result.contracts, 2)
  assert.equal(result.coveredUnits, 2000)
  assert.equal(result.uncoveredUnits, 500)
  assert.equal(result.credit, 5_700_000)
  assert.equal(result.effectiveSale, 58850)
  assert.equal(result.maxProfit, 12_900_000)
})

test('normalization removes expired and duplicate contracts', () => {
  const base = { lval30_UA: 'اهرم', uaInsCode: '1', pDrCotVal_UA: 52400, strikePrice: 56000, contractSize: 1000, remainedDay: 28, lVal18AFC_C: 'ضهرم1', lVal18AFC_P: 'طهرم1', endDate: '20260916' }
  const rows = normalizeOptionRows([[base, base, { ...base, remainedDay: 0, lVal18AFC_C: 'ضهرم2' }]])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].spot, 52400)
})

test('liquidity uses bid ask spread', () => {
  assert.equal(liquidityInfo(970, 1000, 20).tone, 'medium')
  assert.equal(liquidityInfo(0, 1000, 20).tone, 'low')
})

test('black scholes matches a standard call and put example', () => {
  assert.ok(Math.abs(blackScholesPrice('call', 100, 100, 1, 0.05, 0.2) - 10.4506) < 0.001)
  assert.ok(Math.abs(blackScholesPrice('put', 100, 100, 1, 0.05, 0.2) - 5.5735) < 0.001)
})

test('implied volatility recovers the volatility used in market price', () => {
  const market = blackScholesPrice('call', 100, 105, 0.25, 0.3, 0.55)
  const recovered = impliedVolatility('call', market, 100, 105, 0.25, 0.3)
  assert.ok(Math.abs(recovered - 0.55) < 0.0001)
})

test('intrinsic value and moneyness stay separate from theoretical value', () => {
  assert.equal(intrinsicValue('call', 110, 100), 10)
  assert.equal(intrinsicValue('put', 90, 100), 10)
  assert.equal(moneyness('call', 110, 100).code, 'ITM')
  assert.equal(moneyness('call', 90, 100).code, 'OTM')
})

test('covered call YTM annualizes effective sale return', () => {
  const result = coveredCallMetrics({ ...row, days: 30, callBidDepth: 10 }, 1000, 56000)
  const expected = ((56000 + 2850) / 52400) ** (365 / 30) - 1
  assert.ok(Math.abs(result.ytm - expected) < 1e-10)
  assert.equal(result.bestLineValue, 28_500_000)
})

test('probability beyond returns bounded directional probabilities', () => {
  const above = probabilityBeyond(110, 100, 30, 0.3, 0.5, 'above')
  const below = probabilityBeyond(110, 100, 30, 0.3, 0.5, 'below')
  assert.ok(above > 0 && above < 1)
  assert.ok(Math.abs(above + below - 1) < 1e-10)
})
