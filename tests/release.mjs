// Verify the release artifacts exactly as a client sees them, without executing
// the installer, touching a real profile or requiring a network connection.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { copyFile, cp, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { managedFiles } from '../scripts/release-assets.mjs'
import { readManifest } from '../src/main/update/format.mts'
import { assemble, planUpdate } from '../src/main/update/download.mts'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const base = resolve('out', 'releases', version)
const key = await readFile('out/update-public.pem', 'utf8')
const manifest = readManifest(await readFile(join(base, 'manifest.json')), await readFile(join(base, 'manifest.sig')), key)
assert.equal(manifest.version, version)
const signal = new AbortController().signal
const temp = await mkdtemp(resolve('out', 'release-test-'))
try {
  for (const mode of ['installed', 'portable']) {
    const portable = mode === 'portable'
    const target = manifest[mode]
    const dir = join(temp, mode)
    const source = join(dir, 'source')
    const work = join(dir, 'work')
    await mkdir(source, { recursive: true })
    await mkdir(work)
    const exe = portable ? join(dir, 'DeskBandit') : resolve('out/packaging/installer/win-unpacked')
    if (portable) {
      execFileSync('tar.exe', ['-xf', join(base, target.file.replace(/\.bin$/, '.zip')), '-C', dir], { windowsHide: true })
      const managed = JSON.parse(await readFile(join(exe, 'resources/managed-files.json'), 'utf8'))
      assert.deepEqual(await managedFiles(exe), managed)
      assert(managed.includes('resources/updater.exe'))
    }
    const meta = JSON.parse(execFileSync(join(exe, 'DeskBandit.exe'), ['-e',
      "process.stdout.write(require('node:fs').readFileSync('resources/app.asar/package.json'))"
    ], { cwd: exe, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true }))
    assert.equal(meta.version, version)
    assert.equal(meta.deskBanditMode, mode)
    assert.equal(meta.deskBanditUpdateKey, key)
    const payload = await open(join(base, target.file), 'r')
    try {
      assert.equal((await payload.stat()).size, target.size)
      const get = async (url, limit, _signal, range) => {
        if (!range) return readFile(join(base, target.index))
        const bytes = Buffer.alloc(limit)
        assert.equal((await payload.read(bytes, 0, limit, range.start)).bytesRead, limit)
        return bytes
      }
      // Optional local comparison against an actual previous distribution.
      const prior = process.env[portable ? 'TEST_PORTABLE_DIR' : 'TEST_SETUP_EXE']
      if (prior && !portable) await copyFile(prior, join(source, 'installer.exe'))
      const plan = await planUpdate(portable && prior ? prior : source, mode, version, target, signal, get)
      if (portable) assert.deepEqual(plan.files.map(f => f.entry.path), await managedFiles(exe))
      const ready = await assemble(plan, work, signal, () => {}, get)
      for (const { entry, unchanged } of plan.files) {
        const input = portable ? join(exe, entry.path) : join(base, target.file)
        const digest = createHash('sha512').update(await readFile(input)).digest('hex')
        assert.equal(digest, entry.sha512)
        if (!unchanged) assert.equal(createHash('sha512').update(await readFile(join(ready, entry.path))).digest('hex'), digest)
      }
      console.log(mode + ' verified, requested ' + plan.download + ' of ' + target.size + ' bytes')
    } finally { await payload.close() }
    if (process.argv.includes('--desktop')) {
      const sandbox = join(dir, 'app-under-test')
      await cp(exe, sandbox, { recursive: true })
      const res = join(sandbox, 'resources')
      const wrapper = join(res, 'app')
      await rename(join(res, 'app.asar'), join(res, 'subject.asar'))
      await mkdir(wrapper)
      await writeFile(join(wrapper, 'package.json'), JSON.stringify({ ...meta, main: 'update-desktop.cjs' }))
      await copyFile('tests/update-desktop.cjs', join(wrapper, 'update-desktop.cjs'))
      execFileSync(join(sandbox, 'DeskBandit.exe'), [], {
        stdio: 'inherit', timeout: 90000,
        env: { ...process.env, LOCALAPPDATA: dir, DESKBANDIT_TEST_RELEASE: base }
      })
    }
  }
} finally { await rm(temp, { recursive: true, force: true, maxRetries: 5 }) }
