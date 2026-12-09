import test from 'node:test'
import assert from 'node:assert/strict'
import { readFundLive } from './liveFlowMetrics.js'

const clientType = { buy_I_Volume: 200, sell_I_Volume: 100, dEven: 20261209 }
const closingPriceInfo = { pClosing: 30000, qTotTran5J: 300, qTotCap: 9000000, dEven: 20261209 }

test('absent volumes and last trade are unknown, not zero or -100%', () => {
  const row = readFundLive({ clientType: { buy_CountI: 15, sell_CountI: 10 }, closingPriceInfo: { ...closingPriceInfo, priceYesterday: 30000 } })
  assert.equal(row.netFlow, null)
  assert.equal(row.changeLast, null)
  assert.equal(row.individualBuyers, 15)
})

test('rejects unknown turnover, inconsistent turnover, and mismatched sessions', () => {
  for (const fields of [{ qTotCap: null }, { qTotCap: 0 }, { qTotCap: 2999999 }, { dEven: 20261208 }]) {
    assert.equal(readFundLive({ clientType, closingPriceInfo: { ...closingPriceInfo, ...fields } }).netFlow, null)
  }
})

test('keeps valid flow and distinguishes a genuine zero', () => {
  assert.equal(readFundLive({ clientType, closingPriceInfo }).netFlow, 0.0003)
  assert.equal(readFundLive({ clientType: { buy_I_Volume: 0, sell_I_Volume: 0 }, closingPriceInfo: { ...closingPriceInfo, qTotCap: 0 } }).netFlow, 0)
})
