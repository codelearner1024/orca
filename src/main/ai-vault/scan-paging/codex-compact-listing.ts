import type { FileWithMtime, SessionFileDiscovery } from '../session-scanner-types'
import { canonicalCodexRolloutKey } from '../scanners/codex/codex-session-root-dedup'

const STAT_FIELDS = 5

/**
 * Codex files from several homes, kept as a path plus stat numbers instead of file objects. Copies of one
 * rollout must be chosen as one candidate, so they are read back grouped by canonical rollout name.
 */
export class CodexCompactListing {
  private readonly rootDirs: string[] = []
  private readonly paths: string[] = []
  private readonly rootOf: number[] = []
  private stats = new Float64Array(1_024 * STAT_FIELDS)
  // Observations with fields beyond a plain stat keep their object.
  private readonly unusual = new Map<number, FileWithMtime>()

  add(rootDir: string, file: FileWithMtime): void {
    let root = this.rootDirs.indexOf(rootDir)
    if (root === -1) {
      root = this.rootDirs.push(rootDir) - 1
    }
    const at = this.paths.push(file.path) - 1
    this.rootOf.push(root)
    if ((at + 1) * STAT_FIELDS > this.stats.length) {
      const grown = new Float64Array(this.stats.length * 2)
      grown.set(this.stats)
      this.stats = grown
    }
    const plain =
      file.sidecar === 'none' &&
      file.aliasMtimeMs === undefined &&
      file.revision === undefined &&
      [file.sizeBytes, file.dev, file.ino, file.nlink].every((value) => typeof value === 'number')
    if (!plain) {
      this.unusual.set(at, file)
      return
    }
    this.stats.set(
      [file.mtimeMs, file.sizeBytes!, file.dev!, file.ino!, file.nlink!],
      at * STAT_FIELDS
    )
  }

  get size(): number {
    return this.paths.length
  }

  /** Chunks of about `size` files that never split a canonical name; legacy names share one chunk. */
  *chunks(size: number): Generator<SessionFileDiscovery[]> {
    const keys = this.paths.map((path) => canonicalCodexRolloutKey(path))
    const order = keys.map((_, index) => index)
    order.sort((left, right) => compareKeys(keys[left], keys[right]))
    let chunk: number[] = []
    for (let position = 0; position < order.length; position++) {
      const index = order[position]
      chunk.push(index)
      const next = order[position + 1]
      const boundary = next === undefined || (keys[next] !== keys[index] && keys[index] !== null)
      if (boundary && (chunk.length >= size || next === undefined)) {
        yield this.discoveries(chunk)
        chunk = []
      }
    }
  }

  private discoveries(indices: readonly number[]): SessionFileDiscovery[] {
    const byRoot = new Map<number, FileWithMtime[]>()
    for (const index of indices) {
      const files = byRoot.get(this.rootOf[index]) ?? []
      files.push(this.unusual.get(index) ?? this.file(index))
      byRoot.set(this.rootOf[index], files)
    }
    return [...byRoot].map(([root, files]) => ({
      agent: 'codex',
      rootDir: this.rootDirs[root],
      files
    }))
  }

  private file(index: number): FileWithMtime {
    const at = index * STAT_FIELDS
    const mtimeMs = this.stats[at]
    return {
      path: this.paths[index],
      mtimeMs,
      sizeBytes: this.stats[at + 1],
      sidecar: 'none',
      dev: this.stats[at + 2],
      ino: this.stats[at + 3],
      nlink: this.stats[at + 4],
      modifiedAt: new Date(mtimeMs).toISOString()
    }
  }
}

// Legacy names sort last so they stay together for copy proof.
function compareKeys(left: string | null, right: string | null): number {
  if (left === right) {
    return 0
  }
  if (left === null || right === null) {
    return left === null ? 1 : -1
  }
  return left < right ? -1 : 1
}
