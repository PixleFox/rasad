import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRotationTargets, pearsonFlowCorrelation } from '../src/lib/flowCorrelation.js'

test('pearson flow correlation detects opposite movement', () => {
  const points = [-3, -2, -1, 1, 2, 3].map((value) => ({ values: { fixed: value, commodity: -2 * value } }))
  const result = pearsonFlowCorrelation(points, 'fixed', 'commodity')
  assert.equal(result.observations, 6)
  assert.ok(Math.abs(result.value + 1) < 1e-9)
})

test('rotation targets rank simultaneous positive inflows on source exit days', () => {
  const points = [
    { values: { fixed: -10, commodity: 4, leveraged: -1 } },
    { values: { fixed: -5, commodity: 6, leveraged: 2 } },
    { values: { fixed: 3, commodity: -2, leveraged: 1 } },
    { values: { fixed: -2, commodity: 0, leveraged: 1 } },
    { values: { fixed: 4, commodity: -1, leveraged: 2 } },
  ]
  const categories = [{ key: 'fixed' }, { key: 'commodity' }, { key: 'leveraged' }]
  const result = buildRotationTargets(points, 'fixed', categories)
  assert.equal(result[0].key, 'commodity')
  assert.equal(result[0].totalInflow, 10)
  assert.equal(result[0].inflowDays, 2)
})
