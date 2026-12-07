import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeFundWebsiteUrl } from '../src/lib/fundWebsite.js'

test('bare fund hostnames become absolute HTTPS links', () => {
  assert.equal(normalizeFundWebsiteUrl('zomorod.ebidar.ir'), 'https://zomorod.ebidar.ir/')
})

test('existing HTTP and HTTPS fund links are preserved', () => {
  assert.equal(normalizeFundWebsiteUrl('https://example.ir/path'), 'https://example.ir/path')
  assert.equal(normalizeFundWebsiteUrl('http://example.ir'), 'http://example.ir/')
})

test('array values use the first available fund website', () => {
  assert.equal(normalizeFundWebsiteUrl(['', 'www.example.ir']), 'https://www.example.ir/')
})

test('unsafe or malformed fund website values are not linked', () => {
  assert.equal(normalizeFundWebsiteUrl('javascript:alert(1)'), null)
  assert.equal(normalizeFundWebsiteUrl('https://'), null)
  assert.equal(normalizeFundWebsiteUrl(null), null)
})
