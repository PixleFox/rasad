import catalog from '../../server/manager_catalog.json' with { type: 'json' }

const prefixes = [
  ['مشاور سرمایه گذاری ', 'مشاور سرمایه‌گذاری'], ['مشاورسرمایه گذاری ', 'مشاور سرمایه‌گذاری'],
  ['سرمایه گذاری ', 'سرمایه‌گذاری'], ['سبدگردانی ', 'سبدگردان'], ['سبد گردان ', 'سبدگردان'],
  ['سبدگردان ', 'سبدگردان'], ['سبدگردن ', 'سبدگردان'], ['کارگزاری ', 'کارگزاری'],
  ['هلدینگ ', 'هلدینگ'], ['گروه مالی ', 'گروه مالی'], ['گروه ', 'گروه'],
  ['تأمین سرمایه ', 'تامین سرمایه'], ['تامین سرمایه ', 'تامین سرمایه'],
]
const normalize = (raw) => String(raw || '').trim().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[\u200c-\u200f]/g, ' ').replace(/[،,؛;:_–—-]+/g, ' ').replace(/\s+/g, ' ').trim()
const legalPrefix = /^(?:شرکت|مؤسسه|موسسه|نهاد مالی)\s+/
const legalSuffix = /\s*(?:\(|\[)?(?:سهامی\s+خاص|سهامی\s+عام|با\s+مسئولیت\s+محدود|مسئولیت\s+محدود)(?:\)|\])?\s*$/
function splitName(raw) {
  let name = normalize(raw)
  while (legalPrefix.test(name)) name = name.replace(legalPrefix, '').trim()
  let entityType = ''
  for (const [prefix, kind] of prefixes) {
    if (name.startsWith(prefix)) {
      name = name.slice(prefix.length).trim()
      entityType = kind
      break
    }
  }
  return { core: name.replace(legalSuffix, '').trim(), entityType }
}
const keyFor = (raw) => splitName(raw).core.replace(/\s+/g, '')
const invalid = new Set(catalog.invalidNames.map(normalize))
const aliases = new Map()
const cores = new Map()
const ambiguousCores = new Set()
const ids = new Set()
for (const manager of catalog.managers) {
  if (ids.has(manager.id)) throw new Error(`Duplicate manager id: ${manager.id}`)
  ids.add(manager.id)
  for (const alias of [manager.id, manager.core, manager.name, ...manager.aliases]) {
    const key = normalize(alias).replace(/\s+/g, '')
    if (!key || (aliases.has(key) && aliases.get(key).id !== manager.id)) throw new Error(`Ambiguous manager alias: ${alias}`)
    aliases.set(key, manager)
    const coreKey = keyFor(alias)
    if (cores.has(coreKey) && cores.get(coreKey).id !== manager.id) ambiguousCores.add(coreKey)
    cores.set(coreKey, manager)
  }
}
for (const key of ambiguousCores) cores.delete(key)

export function managerIdentity(raw) {
  if (invalid.has(normalize(raw))) return { core: '', canonicalKey: '', entityType: '', displayName: '', registered: false }
  const key = keyFor(raw)
  const manager = aliases.get(normalize(raw).replace(/\s+/g, '')) || cores.get(key)
  if (manager) return { core: manager.core, canonicalKey: manager.id, entityType: manager.entityType, displayName: manager.name, registered: true }
  const fallback = splitName(raw)
  return { ...fallback, canonicalKey: key, displayName: `${fallback.entityType} ${fallback.core}`.trim(), registered: false }
}

export const managerCatalogVersion = catalog.version
