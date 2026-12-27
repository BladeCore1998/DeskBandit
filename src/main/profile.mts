import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type Distribution = 'portable' | 'installed'

export function readDistribution(appDir: string): Distribution {
  const meta = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'))
  if (meta.deskBanditMode === 'portable' || meta.deskBanditMode === 'installed') return meta.deskBanditMode
  throw new Error('缺少 DeskBandit 版本标识，请重新解压或安装完整程序。')
}

export function profilePaths(mode: Distribution, exe: string, appData: string, projectDir?: string) {
  const root = mode === 'portable' ? join(projectDir ?? dirname(exe), 'data') : join(appData, 'DeskBandit')
  return {
    root,
    session: mode === 'portable' ? join(root, 'cache') : root,
    logs: join(root, 'logs'),
    crashes: join(root, 'crashes')
  }
}

export function prepareProfile(paths: ReturnType<typeof profilePaths>) {
  for (const dir of new Set(Object.values(paths))) {
    mkdirSync(dir, { recursive: true })
    // A read-only copy may contain all the directories already. Never silently fall back.
    const probe = join(dir, `.write-test-${process.pid}-${Date.now()}`)
    writeFileSync(probe, '', { flag: 'wx' })
    unlinkSync(probe)
  }
}
