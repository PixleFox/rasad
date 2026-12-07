import assert from 'node:assert/strict'
import test from 'node:test'
import { isOwnMarketMaker, excludeOwnMarketMakerRows } from '../src/lib/fundMarketMakers.js'
import { sumHolderChanges } from '../src/lib/fundHolders.js'
const fund = { code: '64659064562132185' }
const name = 'BFMصندوق سرمایه گذاری .ا.بازارگردانی مهرگان'
test('exclude only the confirmed own market maker, not other investors', () => {
  const rows = [
    { fund, name, changeValue: -100 },
    { fund, name: 'شرکت سرمایه گذاری امین مهرگان', changeValue: 80 },
    { fund, name: 'BFMصندوق بازارگردانی دیگر', changeValue: 20 },
  ]
  assert.equal(sumHolderChanges(rows).net, 0)
  assert.equal(sumHolderChanges(excludeOwnMarketMakerRows(rows)).net, 100)
  assert.equal(rows.length, 3)
  assert.equal(isOwnMarketMaker({ code: 'other' }, { name }), false)
})
test('Arabic characters and spacing do not break the verified identity', () => {
  assert.equal(isOwnMarketMaker(fund, { name: name.replaceAll('ی', 'ي').replaceAll('ک', 'ك') }), true)
})
