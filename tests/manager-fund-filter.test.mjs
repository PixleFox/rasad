import assert from 'node:assert/strict'
import test from 'node:test'
import { filterManagerFunds } from '../src/lib/managerFundFilter.js'

test('default preserves all funds without mutation', () => {
  const funds = [{ type: 11 }, { type: 4 }]
  assert.equal(filterManagerFunds(funds), funds)
  assert.equal(funds.length, 2)
})

test('exclusion handles normalized and source type codes, preserves unknown types', () => {
  const funds = [{ type: 11 }, { type: '11' }, { fundType: 11 }, { type: 4 }, { type: 5 }, {}]
  assert.deepEqual(filterManagerFunds(funds, true), funds.slice(3))
  assert.equal(funds.length, 6)
})

test('both comparison dates omit market-maker assets and counts', () => {
  const current = [{ type: 11, sizeRial: 1000 }, { type: 4, sizeRial: 150 }]
  const prior = [{ type: 11, sizeRial: 900 }, { type: 4, sizeRial: 100 }]
  const sum = (funds) => filterManagerFunds(funds, true).reduce((total, fund) => total + fund.sizeRial, 0)
  assert.equal(sum(current), 150)
  assert.equal(sum(prior), 100)
  assert.equal(filterManagerFunds(current, true).length, 1)
})
