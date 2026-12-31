import { createHash } from 'node:crypto'
import type { FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { chunks, disk, maxIndex, newer, readIndex, readManifest, releases, sha256,
  type Block, type Edition, type Entry, type Target } from './format.mts'

export type Range = { start: number; length: number; total: number }
export type Request = (url: string, limit: number, signal: AbortSignal, range?: Range) => Promise<Buffer>
export class RangeErrorResponse extends Error {}

export const request: Request = async (url, limit, signal, range) => {
  const headers = new Headers({ 'Accept-Encoding': 'identity' })
  const end = range ? range.start + range.length - 1 : 0
  if (range) headers.set('Range', 'bytes=' + range.start + '-' + end)
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(range ? 90000 : 30000)])
  // GitHub redirects the asset to a short-lived signed URL. Keep the Range
  // header, never attach credentials, and reject whole-body responses early.
  for (let redirects = 0; redirects < 5; redirects++) {
    const dest = new URL(url)
    if (dest.protocol !== 'https:' || dest.port || dest.username || dest.password ||
        !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(dest.hostname)) {
      throw new Error('更新下载地址无效。')
    }
    const response = await fetch(dest, { headers, signal: timeout, redirect: 'manual', cache: 'no-store' })
    const reader = response.body?.getReader()
    try {
      const location = response.headers.get('location')
      if ([301, 302, 303, 307, 308].includes(response.status) && location) {
        url = new URL(location, dest).href
        continue
      }
      if (range && (response.status === 200 || response.status === 206 &&
          response.headers.get('content-range') !== 'bytes ' + range.start + '-' + end + '/' + range.total)) {
        throw new RangeErrorResponse('服务器没有返回指定区间，已停止下载。')
      }
      if (response.status !== (range ? 206 : 200) || !reader) throw new Error('下载失败，HTTP ' + response.status)
      const declared = response.headers.get('content-length')
      if (declared && (Number(declared) > limit || (range && Number(declared) !== range.length))) {
        throw new Error('下载长度异常。')
      }
      const parts: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > limit) throw new Error('下载超出预期大小。')
        parts.push(value)
      }
      if (range && size !== range.length) throw new Error('下载不完整。')
      return Buffer.concat(parts)
    } finally { await reader?.cancel().catch(() => {}) }
  }
  throw new Error('更新地址重定向次数过多。')
}

export async function latest(version: string, publicKey: string, signal: AbortSignal, get = request) {
  const base = releases + 'latest/download/'
  const data = await get(base + 'manifest.json', 16384, signal)
  const signature = await get(base + 'manifest.sig', 64, signal)
  const manifest = readManifest(data, signature, publicKey)
  return newer(manifest.version, version) ? manifest : undefined
}

export async function plain(path: string, directory = false) {
  const stat = await disk.lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (stat && !(directory ? stat.isDirectory() : stat.isFile())) throw new Error('更新目录包含链接或异常文件。')
  return !!stat
}

export async function ensureFolder(path: string) {
  if (!await plain(path, true)) await disk.mkdir(path)
}

// Delete only completed workspaces, never a pending transaction or user data.
export async function cleanupCompleted(base: string, mode: Edition, version: string) {
  if (!await plain(base, true)) return
  for (const name of await disk.readdir(base)) {
    if (!/^[a-f0-9]{64}$/.test(name)) continue
    const dir = join(base, name)
    if (!await plain(dir, true) || await plain(join(dir, 'journal'))) continue
    const marker = mode === 'installed' ? 'applied-' + version : 'complete'
    if (!await plain(join(dir, marker))) continue
    // NSIS may still be running when the new app starts. Remove its staged
    // binary first so a long-lived lock leaves the marker for the next launch.
    const staged = join(dir, 'new')
    if (mode === 'installed' && await plain(staged, true)) {
      await disk.rm(staged, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
    }
    await disk.rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

type Piece = Block & { start: number; local?: number }
type FilePlan = { entry: Entry; pieces: Piece[]; unchanged: boolean }
export type Plan = {
  source: string; mode: Edition; target: Target; url: string; files: FilePlan[]; download: number
}

export async function planUpdate(source: string, mode: Edition, version: string, target: Target,
  signal: AbortSignal, get = request): Promise<Plan> {
  const base = releases + 'download/v' + version + '/'
  const index = readIndex(await get(base + target.index, maxIndex, signal), target, mode)
  const files: FilePlan[] = []
  let start = 0
  let download = 0
  for (const entry of index) {
    signal.throwIfAborted()
    const path = join(source, entry.path)
    const available = new Map<string, number>()
    let unchanged = false
    if (entry.path.includes('/')) await plain(dirname(path), true)
    if (await plain(path)) {
      const digest = createHash('sha512')
      let offset = 0
      for await (const bytes of chunks(path, signal)) {
        available.set(sha256(bytes), offset)
        digest.update(bytes)
        offset += bytes.length
      }
      unchanged = digest.digest('hex') === entry.sha512
    }
    const pieces = entry.blocks.map(b => {
      const local = available.get(b.hash)
      const piece = { ...b, start, local }
      start += b.packed
      if (local === undefined && !unchanged) download += b.packed
      return piece
    })
    files.push({ entry, pieces, unchanged })
  }
  return { source, mode, target, files, download, url: base + target.file }
}

function decode(data: Buffer, piece: Piece, mode: Edition) {
  const raw = mode === 'portable' ? inflateRawSync(data, { maxOutputLength: piece.size }) : data
  if (raw.length !== piece.size || sha256(raw) !== piece.hash) throw new Error('更新块校验失败。')
  return raw
}

// Save verified ranges under a directory reserved for this signed index.
// On resume even cached bytes must pass the per-block checks again.
export async function assemble(plan: Plan, folder: string, signal: AbortSignal,
  progress: (size: number) => void, get = request) {
  const { mode, source, target, files } = plan
  const ready = join(folder, 'new')
  const cache = join(folder, 'parts')
  await ensureFolder(ready)
  await ensureFolder(cache)
  let done = 0
  for (const { entry, pieces, unchanged } of files) {
    if (unchanged) continue
    signal.throwIfAborted()
    const dest = join(ready, entry.path)
    if (entry.path.includes('/')) await ensureFolder(dirname(dest))
    if (await plain(dest)) await disk.unlink(dest)
    const digest = createHash('sha512')
    const output = await disk.open(dest, 'wx')
    let input: FileHandle | undefined
    try {
      let i = 0
      while (i < pieces.length) {
        signal.throwIfAborted()
        const piece = pieces[i]
        if (piece.local !== undefined) {
          const bytes = Buffer.alloc(piece.size)
          input ??= await disk.open(join(source, entry.path), 'r')
          const result = await input.read(bytes, 0, piece.size, piece.local)
          if (result.bytesRead !== piece.size || sha256(bytes) !== piece.hash) throw new Error('本地文件已变化，请重新检查。')
          digest.update(bytes)
          await output.writeFile(bytes)
          i++
          continue
        }
        const first = i
        let length = 0
        while (i < pieces.length && pieces[i].local === undefined && length + pieces[i].packed <= 4 * 1024 * 1024) {
          length += pieces[i++].packed
        }
        const part = join(cache, piece.start + '-' + length)
        const unpack = (body: Buffer) => {
          if (body.length !== length) throw new Error('区间长度不正确。')
          return pieces.slice(first, i).map(p => {
            const pos = p.start - piece.start
            return decode(body.subarray(pos, pos + p.packed), p, mode)
          })
        }
        let buffers: Buffer[] | undefined
        if (await plain(part)) {
          try {
            if ((await disk.stat(part)).size === length) buffers = unpack(await disk.readFile(part))
          } catch { /* Discard incomplete or damaged parts. */ }
          if (!buffers) await disk.unlink(part)
        }
        if (!buffers) {
          const body = await get(plan.url, length, signal, { start: piece.start, length, total: target.size })
          buffers = unpack(body)
          await disk.writeFile(part, body, { flag: 'wx' })
        }
        for (const bytes of buffers) {
          digest.update(bytes)
          await output.writeFile(bytes)
        }
        done += length
        progress(done)
      }
      if (digest.digest('hex') !== entry.sha512) throw new Error('重组文件校验失败。')
      await output.sync()
    } finally {
      await Promise.all([input?.close(), output.close()])
    }
  }
  return ready
}
