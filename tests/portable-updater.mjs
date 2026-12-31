import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile, copyFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

// Use a disposable Windows app that acknowledges startup, or fails immediately.
// Never run an NSIS installer or touch the user's installation.
const dir = await mkdtemp(resolve('out', '升级助手-'))
const digest = bytes => createHash('sha512').update(bytes).digest('hex')
const text = path => readFile(path, 'utf8')
const helper = resolve('out/updater.exe')
try {
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const stub = join(dir, 'Test.cs')
  await writeFile(stub, [
    'using System; using System.IO; using System.Threading;',
    'class Test { static void Main(string[] args) {',
    'if (args[0].StartsWith("--deskbandit-update=") && !File.Exists("fail")) {',
    `File.WriteAllText(Path.Combine(".deskbandit-update", args[0].Split('=')[1], "ready"), "");`,
    'Thread.Sleep(600); } } }'
  ].join('\n'))
  for (const fail of [false, true]) {
    const root = join(dir, fail ? 'bad' : 'good')
    const work = join(root, '.deskbandit-update', 'a'.repeat(64))
    await mkdir(join(work, 'new/resources'), { recursive: true })
    await mkdir(join(root, 'resources'))
    await mkdir(join(root, 'data'))
    await writeFile(join(root, 'data/config.json'), 'private')
    await writeFile(join(root, 'resources/app.asar'), 'old')
    await writeFile(join(root, 'unused.dll'), 'unused')
    await writeFile(join(work, 'new/resources/app.asar'), 'new')
    await writeFile(join(work, 'new/added.dll'), 'added')
    if (fail) await writeFile(join(root, 'fail'), '')
    execFileSync(compiler, ['/nologo', '/target:winexe', '/out:' + join(root, 'DeskBandit.exe'), stub], { windowsHide: true })
    const exe = join(work, 'updater.exe')
    await copyFile(helper, exe)
    await writeFile(join(work, 'plan'), [digest('new') + '\tresources/app.asar',
      digest('added') + '\tadded.dll', '-\tunused.dll'].join('\n'))
    const parent = spawnSync(process.execPath, ['-e', ''], { windowsHide: true })
    const result = spawnSync(exe, [String(parent.pid)], { cwd: work, windowsHide: true, timeout: 12000 })
    assert.equal(result.status, fail ? 1 : 0, String(result.error))
    assert.equal(await text(join(root, 'resources/app.asar')), fail ? 'old' : 'new')
    assert.equal(await text(join(root, 'data/config.json')), 'private')
    assert.equal(await text(join(root, fail ? 'unused.dll' : 'added.dll')), fail ? 'unused' : 'added')
    await assert.rejects(text(join(root, fail ? 'added.dll' : 'unused.dll')), { code: 'ENOENT' })
    console.log(fail ? 'Verified failed-start rollback' : 'Verified replacement and new-version startup')
  }
} finally { await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }) }
