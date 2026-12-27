import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { prepareProfile, profilePaths, readDistribution } from '../src/main/profile.mts'

function folders(t) {
  const root = mkdtempSync(join(tmpdir(), 'deskbandit-profile-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, exe: join(root, '移动 目录', 'DeskBandit.exe'), appData: join(root, 'Roaming') }
}

test('portable profile follows the executable and never overwrites existing files', t => {
  const { root, exe, appData } = folders(t)
  const paths = profilePaths('portable', exe, appData)
  assert.equal(paths.root, join(root, '移动 目录', 'data'))
  prepareProfile(paths)
  writeFileSync(join(paths.root, 'config.json'), 'keep')
  prepareProfile(paths)
  assert.equal(readFileSync(join(paths.root, 'config.json'), 'utf8'), 'keep')
  assert.deepEqual(readdirSync(paths.root).sort(), ['cache', 'config.json', 'crashes', 'logs'])
  assert.equal(existsSync(appData), false)
  assert.equal(profilePaths('portable', exe, appData, root).root, join(root, 'data'))
})

test('installed profile uses AppData even if portable data exists nearby', t => {
  const { root, exe, appData } = folders(t)
  const portable = profilePaths('portable', exe, appData)
  prepareProfile(portable)
  const pkg = join(root, 'package.json')
  writeFileSync(pkg, '{}')
  assert.throws(() => readDistribution(root))
  writeFileSync(pkg, JSON.stringify({ deskBanditMode: 'installed' }))
  const installed = profilePaths(readDistribution(root), exe, appData)
  assert.equal(installed.root, join(appData, 'DeskBandit'))
  assert.notEqual(installed.root, portable.root)
  prepareProfile(installed)
})

test('a blocked portable data folder fails without falling back to AppData', t => {
  const { root, exe, appData } = folders(t)
  const paths = profilePaths('portable', exe, appData, root)
  writeFileSync(paths.root, 'untouched')
  assert.throws(() => prepareProfile(paths))
  assert.equal(readFileSync(paths.root, 'utf8'), 'untouched')
  assert.equal(existsSync(appData), false)
})
