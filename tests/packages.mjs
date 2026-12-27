import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

// Run the desktop suite with each packaged runtime and its unmodified ASAR in a
// disposable copy. The temporary entry point redirects AppData before app startup.
const parent = resolve('out', 'test-profile')
mkdirSync(parent, { recursive: true })
for (const target of ['portable', 'installer']) {
  const input = resolve('out', 'packaging', target, 'win-unpacked')
  const mode = target === 'installer' ? 'installed' : 'portable'
  const dir = mkdtempSync(join(parent, '发行包 ' + mode + '-'))
  const resources = join(dir, 'resources')
  const wrapper = join(resources, 'app')
  const exe = join(dir, 'DeskBandit.exe')
  try {
    assert(!existsSync(join(input, 'data')))
    cpSync(input, dir, { recursive: true })
    const metadata = JSON.parse(execFileSync(exe, ['-e',
      "process.stdout.write(require('node:fs').readFileSync('resources/app.asar/package.json'))"
    ], { cwd: dir, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }))
    assert.equal(metadata.deskBanditMode, mode)
    renameSync(join(resources, 'app.asar'), join(resources, 'subject.asar'))
    mkdirSync(wrapper)
    writeFileSync(join(wrapper, 'package.json'), JSON.stringify({ ...metadata, main: 'desktop.cjs' }))
    cpSync('tests/desktop.cjs', join(wrapper, 'desktop.cjs'))
    cpSync('tests/shortcuts.cjs', join(wrapper, 'shortcuts.cjs'))
    // This is the foreground UI test. SW_HIDE would suppress the first normal
    // chat window even though the always-on-top pet can show itself inactive.
    execFileSync(exe, [], {
      stdio: 'inherit', timeout: 115000, env: { ...process.env, TEST_MODE: mode }
    })
    const portable = join(dir, 'data')
    const installed = join(dir, 'Roaming', 'DeskBandit')
    const root = mode === 'portable' ? portable : installed
    assert(existsSync(join(root, 'deskbandit.db')))
    assert(existsSync(join(root, 'config.json')))
    assert(!existsSync(join(mode === 'portable' ? installed : portable, 'deskbandit.db')))
    console.log('Verified ' + mode + ' data location and packaged chat worker.')
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
  }
}
