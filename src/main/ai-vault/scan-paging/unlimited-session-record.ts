import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'

/** The fields the scan changed after the cache row (host, enrichment), including removed ones. */
export function shallowPatch(
  cached: AiVaultSession,
  session: AiVaultSession
): Record<string, unknown> | undefined {
  const before = new Map<string, unknown>(Object.entries(cached))
  const changed: [string, unknown][] = Object.entries(session).filter(
    ([key, value]) => before.get(key) !== value
  )
  const after = new Set(Object.keys(session))
  for (const key of before.keys()) {
    if (!after.has(key)) {
      changed.push([key, undefined])
    }
  }
  return changed.length > 0 ? Object.fromEntries(changed) : undefined
}

// Groups only need to bring alias rows together; a rare collision just dedupes a few unrelated rows by their real keys.
export function hashGroup(value: string): number {
  let low = 0x811c9dc5
  let high = 0x01000193
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    low = Math.imul(low ^ code, 0x01000193)
    high = Math.imul(high ^ code, 0x5bd1e995)
  }
  // Small-integer range keeps the record free of a boxed number.
  return (high ^ (low >>> 7)) & 0x3fffffff
}
