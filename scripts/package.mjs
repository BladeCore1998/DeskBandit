import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Arch, build, Platform } from 'electron-builder'
import { managedFiles } from './release-assets.mjs'

const target = process.argv[2]
if (!['portable', 'installer'].includes(target) || process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('请在 Windows x64 上指定 portable 或 installer。')
}
const portable = target === 'portable'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const filename = `DeskBandit-${portable ? 'Portable' : 'Setup'}-${version}-x64.${portable ? 'zip' : 'exe'}`
const output = join('out', 'packaging', target)
const publicKey = process.env.DESKBANDIT_RELEASE ? readFileSync('out/update-public.pem', 'utf8') : undefined
if (process.env.DESKBANDIT_RELEASE && !publicKey) throw new Error('缺少更新签名公钥。')
if (portable) {
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  execFileSync(compiler, ['/nologo', '/optimize+', '/target:winexe', '/codepage:65001',
    '/out:' + resolve('out/updater.exe'), resolve('scripts/PortableUpdater.cs')], { windowsHide: true, stdio: 'inherit' })
}

// Electron downloads its runtime on first use. A clean runner has no dist/
// after pnpm install, so resolve the executable before handing it to the builder.
const { default: electronExe } = await import('electron')

// Always package a clean staging tree. Never archive a runnable copy or its profile.
await build({
  targets: Platform.WINDOWS.createTarget(portable ? 'dir' : 'nsis', Arch.x64),
  publish: 'never',
  config: {
    appId: 'app.deskbandit.desktop',
    productName: 'DeskBandit',
    publish: [{ provider: 'github', owner: 'BladeCore1998', repo: 'DeskBandit' }],
    artifactName: filename,
    directories: { output },
    electronDist: dirname(electronExe),
    files: ['out/main/**', 'out/preload/**', 'out/renderer/**', 'resources/deskbandit.png', 'resources/recall/**', 'package.json'],
    extraMetadata: { deskBanditMode: portable ? 'portable' : 'installed', deskBanditUpdateKey: publicKey },
    extraResources: portable ? [{ from: 'out/updater.exe', to: 'updater.exe' }] : [],
    asar: true,
    npmRebuild: false,
    win: { icon: 'resources/deskbandit.ico', signExecutable: false },
    nsis: {
      include: 'scripts/installer.nsh',
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      deleteAppDataOnUninstall: false,
      installerLanguages: ['zh_CN', 'en_US']
    }
  }
})

mkdirSync('release', { recursive: true })
if (portable) {
  const clean = join(output, 'win-unpacked')
  if (existsSync(join(clean, 'data'))) throw new Error('打包目录包含用户数据。')
  const inventory = 'resources/managed-files.json'
  writeFileSync(join(clean, inventory), JSON.stringify([...await managedFiles(clean), inventory].sort()))
  // The Windows zip target flattens the app. Archive a fresh named directory
  // so extracting into an existing folder never scatters DLLs alongside it.
  const stage = mkdtempSync(join(output, 'archive-'))
  try {
    cpSync(clean, join(stage, 'DeskBandit'), { recursive: true })
    execFileSync('tar.exe', ['-a', '-cf', resolve(output, filename), '-C', stage, 'DeskBandit'], { windowsHide: true })
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  cpSync(clean, join('release', 'DeskBandit-Portable'), { recursive: true })
} else {
  for (const name of [filename + '.blockmap', 'latest.yml']) {
    copyFileSync(join(output, name), join('release', name))
  }
}
copyFileSync(join(output, filename), join('release', filename))
console.log('生成完成', join('release', filename))
