import test from 'node:test'
import assert from 'node:assert/strict'
import {adjustedMarketReturn, unitAdjustmentFactor, suspectedUnitAction, comparableRangeReturn} from '../src/lib/fundUnitAdjustments.js'

test('official adjusted daily chain handles split and endpoint last price', () => {
  const rows=[{dEven:20260901,pClosing:100000,pDrCotVal:101000},
    {dEven:20260902,pClosing:1010,pDrCotVal:1020,priceYesterday:1000}]
  const expected=(1.01*(1020/1010)/(101000/100000)-1)*100
  assert.ok(Math.abs(adjustedMarketReturn(rows,rows[0],rows[1])-expected)<1e-10)
  assert.equal(adjustedMarketReturn([rows[0],{...rows[1],priceYesterday:0}],rows[0],rows[1]),null)
})
test('confirmed factors use exact instrument and event date', () => {
  const actions=[{fundId:'ins:1',effectiveDate:'2026-09-02',factor:100,status:'confirmed',source:'https://codal.ir/notice'}]
  assert.equal(unitAdjustmentFactor('ins:1','2026-09-01','2026-09-02',actions),100)
  assert.equal(unitAdjustmentFactor('ins:2','2026-09-01','2026-09-02',actions),1)
  assert.equal(unitAdjustmentFactor('ins:1','2026-09-02','2026-09-03',actions),1)
})
test('unverified reciprocal jump quarantined, ordinary money flow retained', () => {
  assert.ok(suspectedUnitAction(100,10000,10000,100))
  assert.equal(suspectedUnitAction(100,200,10000,10100),false)
  const start={returnValue:10000,returnValueSource:'tsetmc-market',returnValueBasis:'raw-price'}
  assert.equal(comparableRangeReturn(start,{...start,returnValue:1.1,returnValueBasis:'adjusted-index'},'ins:1'),null)
})
