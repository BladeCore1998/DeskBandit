import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Arch, build, Platform } from 'electron-builder'

const target = process.argv[2]
if (!['portable', 'installer'].includes(target) || process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('请在 Windows x64 上指定 portable 或 installer。')
}
const portable = target === 'portable'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const filename = `DeskBandit-${portable ? 'Portable' : 'Setup'}-${version}-x64.${portable ? 'zip' : 'exe'}`
const output = join('out', 'packaging', target)

// Always package a clean staging tree. Never archive a runnable copy or its profile.
await build({
  targets: Platform.WINDOWS.createTarget(portable ? 'zip' : 'nsis', Arch.x64),
  publish: 'never',
  config: {
    appId: 'app.deskbandit.desktop',
    productName: 'DeskBandit',
    artifactName: filename,
    directories: { output },
    electronDist: 'node_modules/electron/dist',
    files: ['out/main/**', 'out/preload/**', 'out/renderer/**', 'resources/deskbandit.png', 'resources/recall/**', 'package.json'],
    extraMetadata: { deskBanditMode: portable ? 'portable' : 'installed' },
    asar: true,
    npmRebuild: false,
    win: { icon: 'resources/deskbandit.ico', signExecutable: false },
    nsis: {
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
copyFileSync(join(output, filename), join('release', filename))
if (portable) {
  const clean = join(output, 'win-unpacked')
  if (existsSync(join(clean, 'data'))) throw new Error('打包目录包含用户数据。')
  cpSync(clean, join('release', 'DeskBandit-Portable'), { recursive: true })
}
console.log('生成完成', join('release', filename))
