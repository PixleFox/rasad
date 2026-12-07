import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../server/manager_catalog.json' with { type: 'json' }
import { managerIdentity } from '../src/lib/managerIdentity.js'

test('all catalog aliases have one stable id and display name', () => {
  for (const entry of catalog.managers) {
    for (const alias of [entry.id, entry.core, entry.name, ...entry.aliases]) {
      const actual = managerIdentity(alias)
      assert.equal(actual.canonicalKey, entry.id, alias)
      assert.equal(actual.displayName, entry.name, alias)
    }
  }
})

test('approved merges do not merge merely similar companies', () => {
  for (const names of [
    ['پاداش', 'گروه پاداش سرمایه', 'سرمایه گذاری پاداش سرمایه'],
    ['سبدگردان کورش', 'سبدگردان کوروش'],
    ['ایساتیس پویا', 'پویا کیش', 'سبد گردان ایساتیس پویا کیش'],
  ]) assert.equal(new Set(names.map(name => managerIdentity(name).canonicalKey)).size, 1)
  assert.notEqual(managerIdentity('سبدگردان لقمان').canonicalKey, managerIdentity('گروه سرمایه گذاری لقمان').canonicalKey)
  assert.notEqual(managerIdentity('سبدگردان رایا نیکان').canonicalKey, managerIdentity('سبدگردان رایاسهم').canonicalKey)
})

test('invalid names stay unassigned; unknown names stay distinct', () => {
  for (const name of catalog.invalidNames) assert.equal(managerIdentity(name).canonicalKey, '')
  assert.equal(managerIdentity('سبدگردان کوروش نوین').registered, false)
})
