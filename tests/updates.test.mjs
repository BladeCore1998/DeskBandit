import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { makeTarget } from '../scripts/release-assets.mjs'
import { names, newer, managedPath, readIndex, readManifest, sha256 } from '../src/main/update/format.mts'
import { cleanupCompleted, planUpdate, assemble, latest, request, RangeErrorResponse } from '../src/main/update/download.mts'

const signal = new AbortController().signal

test('cleanup preserves pending downloads, other versions and rollback journals', async t => {
  const base = await mkdtemp(join(tmpdir(), 'DeskBandit cleanup '))
  t.after(() => rm(base, { recursive: true, force: true }))
  const entries = [[], ['applied-1.0.0'], ['journal', 'complete'], ['applied-2.0.0'], ['complete']]
  const names = entries.map((_, i) => String(i).repeat(64))
  for (const [i, files] of entries.entries()) {
    await mkdir(join(base, names[i]))
    for (const file of files) await writeFile(join(base, names[i], file), '')
  }
  await cleanupCompleted(base, 'portable', '2.0.0')
  assert.deepEqual((await readdir(base)).sort(), names.slice(0, 4))
  await cleanupCompleted(base, 'installed', '2.0.0')
  assert.deepEqual((await readdir(base)).sort(), names.slice(0, 3))
})

test('cleanup tolerates Windows holding the staged EXE briefly after relaunch', {
  skip: process.platform !== 'win32'
}, async t => {
  const base = await mkdtemp(join(tmpdir(), 'DeskBandit locked '))
  const dir = join(base, 'a'.repeat(64))
  const exe = join(dir, 'new', 'installer.exe')
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(join(dir, 'new'), { recursive: true })
  await writeFile(join(dir, 'applied-2.0.0'), '')
  // A short-lived copy of Node holds the same file lock, without installing anything.
  await copyFile(process.execPath, exe)
  const child = spawn(exe, ['-e', "console.log('ready'); setTimeout(() => {}, 400)"], { windowsHide: true })
  const exited = once(child, 'exit')
  await once(child.stdout, 'data')
  try {
    await cleanupCompleted(base, 'installed', '2.0.0')
  } finally { await exited }
  assert.deepEqual(await readdir(base), [])
})

test('stable versions, signed manifests and pinned release paths', async () => {
  assert(newer('0.10.0', '0.9.9'))
  assert(!newer('1.0.0', '1.0.0'))
  assert(!newer('0.9.9', '1.0.0'))
  for (const bad of ['0.1', '0.0.5-beta', '../2.3.4', '1.02.3']) assert.throws(() => newer(bad, '1.0.0'))
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const pub = publicKey.export({ type: 'spki', format: 'pem' })
  const version = '0.5.10'
  const target = mode => ({ ...names(version, mode), size: 50, indexHash: 'a'.repeat(64) })
  const meta = { schema: 1, version, installed: target('installed'), portable: target('portable'), notes: '测试' }
  const data = Buffer.from(JSON.stringify(meta))
  const sig = sign(null, data, privateKey)
  const get = async url => url.endsWith('.sig') ? sig : data
  assert.deepEqual(await latest('0.4.0', pub, signal, get), meta)
  assert.equal(await latest('1.0.0', pub, signal, get), undefined)
  assert.throws(() => readManifest(Buffer.concat([data, Buffer.from(' ')]), sig, pub), /签名/)
  meta.portable.file = 'https://other.example/update'
  const wrong = Buffer.from(JSON.stringify(meta))
  assert.throws(() => readManifest(wrong, sign(null, wrong, privateKey), pub), /更新文件/)
})

test('untrusted paths, lengths and index data fail closed', () => {
  for (const name of ['data', 'DATA/config.json', 'data/deskbandit.db', 'a/../app.asar', '../file', '/root',
    'C:\\x', 'resources/hello:ads', 'aux', 'resources/COM1.txt', 'x.', 'resources/../data']) {
    assert.equal(managedPath(name), false, name)
  }
  const index = gzipSync(JSON.stringify([{ path: 'data/config.json', blocks: [], sha512: '0'.repeat(128) }]))
  assert.throws(() => readIndex(index, { indexHash: '0'.repeat(64) }, 'portable'), /校验/)
  assert.throws(() => readIndex(index, { indexHash: sha256(index) }, 'portable'), /无效/)
})

test('range transport preserves headers on redirects, rejects 200, wrong 206 and external hosts', async t => {
  let status = 200
  let range = 'bytes 7-8/9'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.get('Range'), 'bytes=7-8')
    if (url.hostname === 'github.com') return Response.redirect('https://release-assets.githubusercontent.com/payload')
    return new Response('ab', { status, headers: { 'Content-Range': range } })
  })
  const fetchPart = () => request('https://github.com/owner/repo/releases/download/v1/payload', 2, signal,
    { start: 7, length: 2, total: 9 })
  await assert.rejects(fetchPart, RangeErrorResponse)
  status = 206
  assert.equal((await fetchPart()).toString(), 'ab')
  range = 'bytes 0-1/9'
  await assert.rejects(fetchPart, RangeErrorResponse)
  await assert.rejects(request('https://example.org/manifest.json', 50, signal), /地址/)
})

for (const mode of ['installed', 'portable']) test(mode + ' reuses old blocks, resumes and verifies every file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'DeskBandit 增量 '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'old')
  const next = join(dir, 'next')
  for (const folder of [source, next]) await mkdir(join(folder, 'resources'), { recursive: true })
  const name = mode === 'portable' ? 'DeskBandit.exe' : 'installer.exe'
  const original = randomBytes(3 * 1024 * 1024)
  const updated = Buffer.concat([Buffer.from('insertion'), original, randomBytes(350000)])
  await writeFile(join(source, name), original)
  await writeFile(join(next, name), updated)
  await writeFile(join(next, 'resources/app.asar'), 'new app')
  await writeFile(join(next, 'resources/updater.exe'), 'updater')
  await writeFile(join(next, 'resources/managed-files.json'), '[]')
  await mkdir(join(source, 'data'))
  await writeFile(join(source, 'data/config.json'), 'keep')
  const target = await makeTarget('1.0.0', mode, mode === 'portable' ? next : join(next, name), dir)
  const payload = await readFile(join(dir, target.file))
  const index = await readFile(join(dir, target.index))
  const ranges = []
  let bad = true
  const get = async (url, limit, _signal, range) => {
    if (!range) return index
    assert.equal(limit, range.length)
    assert(url.endsWith('/download/v1.0.0/' + target.file))
    const data = Buffer.from(payload.subarray(range.start, range.start + range.length))
    ranges.push(range.start)
    if (bad && ranges.length === 2) data[0] ^= 1
    return data
  }
  const plan = await planUpdate(source, mode, '1.0.0', target, signal, get)
  assert(plan.download < target.size / 2)
  assert(plan.download > 0)
  const work = join(dir, 'work')
  await mkdir(work)
  await assert.rejects(assemble(plan, work, signal, () => {}, get))
  assert.equal(ranges.length, 2)
  bad = false
  const ready = await assemble(plan, work, signal, () => {}, get)
  assert.equal(ranges.filter(offset => offset === 0).length, 1)
  assert.deepEqual(await readFile(join(ready, name)), updated)
  assert.equal(await readFile(join(source, 'data/config.json'), 'utf8'), 'keep')
  assert.deepEqual(await readFile(join(source, name)), original)
  const noSource = await planUpdate(join(dir, 'missing'), mode, '1.0.0', target, signal, get)
  assert.equal(noSource.download, target.size)
  const aborted = AbortSignal.abort()
  await assert.rejects(assemble(plan, work, aborted, () => {}, get), { name: 'AbortError' })
  const changed = { ...plan, files: plan.files.map(f => ({ ...f, entry: { ...f.entry, sha512: createHash('sha512').digest('hex') } })) }
  await assert.rejects(assemble(changed, work, signal, () => {}, get), /重组/)
})
