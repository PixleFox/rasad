import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyTradeMethod, TRADE_METHOD } from '../src/lib/fundClassification.js'
import { selectRecentlyInitiatedFunds } from '../src/lib/newFunds.js'
import { calculateClassicLeverageRatio } from '../src/lib/leveraged.js'
import { getFundCapacityStatus } from '../src/lib/fundCapacity.js'
import { buildDataCoverage } from '../src/lib/dataCoverage.js'


test('ETF requires both the upstream label and a complete market identity', () => {
  assert.equal(classifyTradeMethod({ typeOfInvest: 'Negotiable', insCode: '11', smallSymbolName: 'نماد' }), TRADE_METHOD.ETF)
  assert.equal(classifyTradeMethod({ typeOfInvest: 'Negotiable' }), TRADE_METHOD.ETF)
  assert.equal(classifyTradeMethod({ typeOfInvest: 'IssuanceAndCancellation' }), TRADE_METHOD.ISSUANCE)
})

test('new-fund alert survives missed visit days and ignores old funds', () => {
  const funds = [
    { id: 'new', initiationDate: '2026-07-11', name: 'جدید' },
    { id: 'old', initiationDate: '2025-01-01', name: 'قدیمی' },
  ]
  assert.deepEqual(selectRecentlyInitiatedFunds(funds, '2026-08-11', 45).map((fund) => fund.id), ['new'])
})

test('classic leveraged ratio uses total assets over TSETMC premium-unit assets', () => {
  const ratio = calculateClassicLeverageRatio({
    totalNetAsset: 121_469_940_807_881,
    issuedUnits: 1_391_529_998,
    premiumNav: 49_358,
  })
  assert.ok(Math.abs(ratio - 1.7685555) < 1e-6)
})

test('classic leveraged ratio rejects missing or inconsistent inputs', () => {
  assert.equal(calculateClassicLeverageRatio({ totalNetAsset: 100, issuedUnits: 0, premiumNav: 10 }), null)
  assert.equal(calculateClassicLeverageRatio({ totalNetAsset: 90, issuedUnits: 10, premiumNav: 10 }), null)
})

test('fund ceiling label requires exact, current TSETMC capacity equality', () => {
  assert.deepEqual(getFundCapacityStatus({
    issuedUnits: 12_000_000_000,
    maxUnits: 12_000_000_000,
    dataDate: 20260810,
  }), {
    valid: true,
    isAtCapacity: true,
    issuedUnits: 12_000_000_000,
    maxUnits: 12_000_000_000,
    remainingUnits: 0,
    dataDate: 20260810,
  })
})

test('fund ceiling label stays off for residual capacity or invalid data', () => {
  assert.equal(getFundCapacityStatus({ issuedUnits: 999, maxUnits: 1_000, dataDate: 20260810 }).isAtCapacity, false)
  assert.equal(getFundCapacityStatus({ issuedUnits: 1_001, maxUnits: 1_000, dataDate: 20260810 }).valid, false)
  assert.equal(getFundCapacityStatus({ issuedUnits: 1_000, maxUnits: 1_000, dataDate: 0 }).valid, false)
})

test('coverage contract accounts for every API row without dropping undated funds', () => {
  const funds = [
    { regNo: '1', dataDate: '2026-09-06', identitySource: 'fipiran' },
    { regNo: '2', dataDate: '2026-09-05', returnValueSource: 'tsetmc-market' },
    { regNo: '3', dataDate: null },
  ]
  const coverage = buildDataCoverage({ funds, requestedDate: '2026-09-06', dataDate: '2026-09-06' })
  assert.equal(coverage.total, funds.length)
  assert.equal(coverage.total, coverage.current + coverage.fallback + coverage.undated)
  assert.equal(coverage.valid, true)
})
