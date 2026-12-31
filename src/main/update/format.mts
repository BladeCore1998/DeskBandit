import { createHash, createPublicKey, verify } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs/promises'

// Electron otherwise treats resources/app.asar as a directory.
export const disk: typeof nodeFs = process.versions.electron
  ? createRequire(process.execPath)('original-fs').promises : nodeFs
export const repository = 'BladeCore1998/DeskBandit'
export const releases = 'https://github.com/' + repository + '/releases/'
export const versionPattern = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/
export const maxBlock = 256 * 1024
export const maxIndex = 8 * 1024 * 1024
export const maxAsset = 2 ** 31 - 1
export type Edition = 'installed' | 'portable'
export interface Target {
  file: string
  size: number
  index: string
  indexHash: string
}
export interface Manifest {
  schema: 1
  version: string
  notes: string
  installed: Target
  portable: Target
}
export type Block = { hash: string; size: number; packed: number }
export type Entry = { path: string; sha512: string; blocks: Block[] }

export function names(version: string, mode: Edition) {
  const file = mode === 'installed' ? 'DeskBandit-Setup-' + version + '-x64.exe'
    : 'DeskBandit-Portable-' + version + '-x64.bin'
  return { file, index: file + (mode === 'installed' ? '.blocks.gz' : '.blockmap') }
}

export function newer(next: string, current: string) {
  if (!versionPattern.test(next) || !versionPattern.test(current)) throw new Error('版本号不正确。')
  const a = next.split('.').map(Number)
  const b = current.split('.').map(Number)
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0
}

export function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function readManifest(data: Buffer, signature: Buffer, publicKey: string): Manifest {
  const key = createPublicKey(publicKey)
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, data, key, signature)) {
    throw new Error('更新签名无效，已停止。')
  }
  const value: Manifest = JSON.parse(data.toString('utf8'))
  if (value.schema !== 1 || typeof value.version !== 'string' || !versionPattern.test(value.version) ||
      typeof value.notes !== 'string' || value.notes.length > 2000) throw new Error('无效的版本清单。')
  for (const mode of ['installed', 'portable'] as const) {
    const target = value[mode]
    const expected = names(value.version, mode)
    if (target.file !== expected.file || target.index !== expected.index ||
        !/^[a-f0-9]{64}$/.test(target.indexHash) || !validSize(target.size, maxAsset)) {
      throw new Error('更新文件信息无效。')
    }
  }
  return value
}

function validSize(n: number, limit: number) {
  return Number.isSafeInteger(n) && n > 0 && n <= limit
}

// Only paths in the Windows distribution may be managed. In particular no
// aliases, drive names, ADS, profiles, update workspace or parent traversals.
export function managedPath(path: string) {
  return typeof path === 'string' && path.length <= 200 &&
    /^(?:(?:resources|locales)\/)?[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(path) &&
    !/^(data|\.deskbandit-update)(\/|$)/i.test(path) &&
    !/(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(path)
}

export function readIndex(bytes: Buffer, target: Target, mode: Edition): Entry[] {
  if (sha256(bytes) !== target.indexHash) throw new Error('更新索引校验失败。')
  const files: Entry[] = JSON.parse(gunzipSync(bytes, { maxOutputLength: maxIndex * 4 }).toString())
  const paths = new Set<string>()
  let length = 0
  let unpacked = 0
  if (!Array.isArray(files) || !files.length || files.length > 2048) throw new Error('无效的文件清单。')
  for (const file of files) {
    if (!managedPath(file.path) || paths.has(file.path.toLowerCase()) ||
        !/^[a-f0-9]{128}$/.test(file.sha512) || !Array.isArray(file.blocks)) throw new Error('无效的更新文件。')
    paths.add(file.path.toLowerCase())
    for (const b of file.blocks) {
      if (!validSize(b.size, maxBlock) || !validSize(b.packed, maxBlock + 1024) ||
          !/^[a-f0-9]{64}$/.test(b.hash) || (mode === 'installed' && b.packed !== b.size)) {
        throw new Error('无效的数据块。')
      }
      length += b.packed
      unpacked += b.size
    }
  }
  if (length !== target.size || unpacked > maxAsset || (mode === 'installed'
    ? files.length !== 1 || files[0].path !== 'installer.exe'
    : !paths.has('deskbandit.exe') || !paths.has('resources/app.asar'))) throw new Error('更新内容不完整。')
  return files
}

// Stable gear table. Boundaries depend on recent content, so inserting bytes
// in an ASAR doesn't invalidate the entire tail. Keep v1 stable across builds.
const gear = Array.from({ length: 256 }, (_, i) => createHash('sha256').update(Buffer.from([i])).digest().readUInt32LE())
export async function* chunks(path: string, signal?: AbortSignal) {
  const input = await disk.open(path, 'r')
  try {
    const buf = Buffer.allocUnsafe(maxBlock * 4)
    let used = 0
    for (;;) {
      signal?.throwIfAborted()
      const { bytesRead } = await input.read(buf, used, buf.length - used)
      const limit = used + bytesRead
      let start = 0
      let hash = 0
      for (let i = 0; i < limit; i++) {
        hash = ((hash << 1) + gear[buf[i]]) >>> 0
        const size = i - start + 1
        if (size === maxBlock || (size >= 16384 && (hash & 65535) === 0)) {
          yield buf.subarray(start, i + 1)
          start = i + 1
          hash = 0
        }
      }
      used = limit - start
      if (!bytesRead) {
        if (used) yield buf.subarray(start, limit)
        return
      }
      buf.copy(buf, 0, start, limit)
    }
  } finally { await input.close() }
}
