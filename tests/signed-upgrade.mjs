// This test installs and restarts the packaged app. Never use a developer PC,
// self-hosted runner, real profile, remote download source or live model.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Chat } from '../src/main/agent/chat.mts'
import { readIndex, readManifest } from '../src/main/update/format.mts'

const env = process.env
assert(process.platform === 'win32' && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted' &&
  env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' && !env.DESKBANDIT_UPDATE_KEY,
  'Run this only in the dedicated signed rehearsal workflow on a disposable Windows runner')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const release = resolve('out', 'releases', version)
const key = readFileSync('out/update-public.pem', 'utf8')
const manifest = readManifest(readFileSync(join(release, 'manifest.json')), readFileSync(join(release, 'manifest.sig')), key)
assert.equal(manifest.version, version)
const options = { stdio: 'inherit', windowsHide: true, timeout: 240000 }
const digest = path => createHash('sha512').update(readFileSync(path)).digest('hex')

function buildBaseline() {
  // Only the first process has the test driver. The candidate and its signed
  // manifest were built before this step and are never changed by this build.
  const pkg = readFileSync('package.json')
  const main = readFileSync('out/main/index.js')
  const driver = 'out/main/upgrade-client.cjs'
  writeFileSync(driver, readFileSync('tests/upgrade-client.cjs'), { flag: 'wx' })
  try {
    writeFileSync('package.json', JSON.stringify({ ...JSON.parse(pkg), version: '0.0.1' }))
    writeFileSync('out/main/index.js', "require('./upgrade-client.cjs')\n" + main)
    for (const edition of ['portable', 'installer']) {
      execFileSync(process.execPath, ['scripts/package.mjs', edition], {
        ...options, env: { ...env, DESKBANDIT_RELEASE: '1' }
      })
    }
  } finally {
    writeFileSync('package.json', pkg)
    writeFileSync('out/main/index.js', main)
    unlinkSync(driver)
  }
}

function metadata(root) {
  return JSON.parse(execFileSync(join(root, 'DeskBandit.exe'), ['-e',
    "process.stdout.write(require('node:fs').readFileSync('resources/app.asar/package.json'))"
  ], { cwd: root, windowsHide: true, timeout: 15000, env: { ...env, ELECTRON_RUN_AS_NODE: '1' } }))
}

async function profileCheck(profile, mode, create) {
  const settings = { baseURL: 'https://example.test/v1', model: 'test-' + mode, sharePet: true }
  const config = join(profile, 'config.json')
  const file = join(profile, 'deskbandit.db')
  const manual = join(profile, 'manual-updates')
  const turn = { question: '今天有什么安排？', answer: '今天一起散步。' }
  const note = { kind: 'topic', keyword: '猫咪', text: '我家猫咪叫布丁' }
  if (create) {
    mkdirSync(profile, { recursive: true })
    assert(!existsSync(file))
    writeFileSync(config, JSON.stringify(settings), { flag: 'wx' })
    writeFileSync(manual, '', { flag: 'wx' })
  }
  assert(existsSync(manual))
  assert.deepEqual(JSON.parse(readFileSync(config)), settings)
  const chat = new Chat(file, async (_request, emit) => emit(turn.answer), () => {})
  try {
    chat.configure({ ...settings, key: '' })
    if (create) {
      await chat.send(turn.question)
      chat.change({ type: 'save', note })
    }
    assert.deepEqual(chat.history(), [turn])
    assert(chat.notebook().notes.some(n => n.text === note.text && n.keyword === note.keyword))
  } finally { chat.close() }
}

async function exercise(mode) {
  const portable = mode === 'portable'
  const dir = mkdtempSync(join(env.RUNNER_TEMP, 'upgrade-'))
  const root = join(dir, 'DeskBandit')
  const profile = portable ? join(root, 'data') : join(env.APPDATA, 'DeskBandit')
  const cache = join(env.LOCALAPPDATA, 'deskbandit-updater', 'installer.exe')
  const report = join(dir, 'download.json')
  const target = manifest[mode]
  if (portable) {
    execFileSync('tar.exe', ['-xf', resolve('release/DeskBandit-Portable-0.0.1-x64.zip'), '-C', dir], options)
  } else {
    const setup = resolve('release/DeskBandit-Setup-0.0.1-x64.exe')
    execFileSync(setup, ['/S', '/D=' + root], options)
    assert.equal(digest(cache), digest(setup), 'Missing initial NSIS cache')
  }
  const before = metadata(root)
  assert.equal(before.version, '0.0.1')
  assert.equal(before.deskBanditMode, mode)
  assert.equal(before.deskBanditUpdateKey, key)
  await profileCheck(profile, mode, true)
  execFileSync(join(root, 'DeskBandit.exe'), [], {
    ...options, cwd: root,
    env: { ...env, UPGRADE_RELEASE: release, UPGRADE_MODE: mode, UPGRADE_PROFILE: profile, UPGRADE_REPORT: report }
  })
  const result = JSON.parse(readFileSync(report))
  assert.equal(result.version, version)
  assert.equal(result.mode, mode)
  assert(result.requests > 0 && result.received > 0 && result.received < target.size)
  const work = join(portable ? root : join(env.LOCALAPPDATA, 'deskbandit-updater'), '.deskbandit-update', target.indexHash)
  try {
    execFileSync('pwsh.exe', ['-NoProfile', '-File', resolve('tests/wait-for-upgrade.ps1'), root, mode, work], options)
  } catch (error) {
    if (!portable) {
      console.error('NSIS cache matches candidate:', existsSync(cache) && digest(cache) === digest(join(release, target.file)))
      console.error('Version at installation path:', existsSync(join(root, 'DeskBandit.exe')) ? metadata(root).version : 'missing')
    }
    throw error
  }
  const after = metadata(root)
  assert.equal(after.deskBanditMode, mode)
  assert.equal(after.version, version)
  assert.equal(after.deskBanditUpdateKey, key)
  for (const entry of readIndex(readFileSync(join(release, target.index)), target, mode)) {
    assert.equal(digest(portable ? join(root, entry.path) : cache), entry.sha512, entry.path)
  }
  await profileCheck(profile, mode, false)
  const message = mode + ' 0.0.1 → ' + version + ' | ' + result.requests + ' ranges | ' + result.received +
    ' / ' + target.size + ' bytes | verified restart, chat, notebook and settings'
  console.log(message)
  if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, message + '\n', { flag: 'a' })
}

const action = process.argv[2]
if (action === 'build') buildBaseline()
else if (action === 'portable' || action === 'installed') await exercise(action)
else throw new Error('Expected build, portable or installed')
