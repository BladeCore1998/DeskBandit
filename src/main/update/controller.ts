import { app, dialog, shell } from 'electron'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { disk, managedPath, releases, type Edition, type Manifest } from './format.mts'
import { assemble, ensureFolder, latest, plain, planUpdate, RangeErrorResponse, type Plan } from './download.mts'
import type { UpdateCommand, UpdateStatus } from '../../shared/updates.mts'

const workspace = '.deskbandit-update'

async function portablePlan(plan: Plan, folder: string) {
  const old: string[] = JSON.parse(await disk.readFile(join(plan.source, 'resources/managed-files.json'), 'utf8'))
  if (!Array.isArray(old) || !old.every(managedPath)) throw new Error('旧版程序清单无效。')
  const paths = new Set(plan.files.map(f => f.entry.path.toLowerCase()))
  const lines = plan.files.filter(f => !f.unchanged).map(f => f.entry.sha512 + '\t' + f.entry.path)
  for (const name of old) if (!paths.has(name.toLowerCase())) lines.push('-\t' + name)
  if (!lines.length) throw new Error('更新文件与当前版本相同。')
  for (const file of ['plan', 'updater.exe']) {
    const path = join(folder, file)
    if (await plain(path)) await disk.unlink(path)
  }
  await disk.writeFile(join(folder, 'plan'), lines.join('\n'), { flag: 'wx' })
  const helper = join(folder, 'updater.exe')
  await disk.copyFile(join(plan.source, 'resources/updater.exe'), helper, disk.constants.COPYFILE_EXCL)
  return helper
}

async function restart(plan: Plan, folder: string) {
  const portable = plan.mode === 'portable'
  let exe: string
  if (portable) {
    exe = await portablePlan(plan, folder)
  } else {
    exe = join(folder, 'new', 'installer.exe')
    const file = plan.files[0]
    if (file.unchanged || !await plain(exe) ||
        createHash('sha512').update(await disk.readFile(exe)).digest('hex') !== file.entry.sha512) {
      throw new Error('安装包校验失败。')
    }
  }
  const child = spawn(exe, portable ? [String(process.pid)] : ['/S', '--updated', '--force-run'], {
    cwd: folder, detached: true, stdio: 'ignore', windowsHide: true
  })
  await once(child, 'spawn')
  child.unref()
  app.quit()
}

// Only acknowledge the new portable build after normal startup and renderer load.
export async function acknowledgeUpdate(mode: Edition) {
  if (mode !== 'portable' || !app.isPackaged) return
  const marker = process.argv.find(arg => /^--deskbandit-update=[a-f0-9]{64}$/.test(arg))
  if (marker) {
    const folder = join(dirname(process.execPath), workspace, marker.split('=')[1])
    if (await plain(dirname(folder), true) && await plain(folder, true) && await plain(join(folder, 'journal'))) {
      await disk.writeFile(join(folder, 'ready'), '', { flag: 'wx' })
    }
  }
  if (process.argv.includes('--deskbandit-rollback')) {
    dialog.showErrorBox('升级未完成', '新版未能正常启动，已恢复原来的程序文件。')
  }
}

export function updates(mode: Edition, changed: (state: UpdateStatus) => void, busy: () => boolean) {
  const version = app.getVersion()
  const enabled = app.isPackaged && process.platform === 'win32' && !process.env.TEST_MODE && !process.env.DESKBANDIT_TEST_ROOT
  const key = enabled && JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).deskBanditUpdateKey
  const prefs = join(app.getPath('userData'), 'manual-updates')
  const source = mode === 'portable' ? dirname(process.execPath)
    : join(process.env.LOCALAPPDATA || app.getPath('appData'), 'deskbandit-updater')
  const base = join(source, workspace)
  let state: UpdateStatus = { phase: key ? 'idle' : 'disabled', version, automatic: !!key }
  let manifest: Manifest | undefined
  let plan: Plan | undefined
  let transfer: AbortController | undefined
  let confirming = false

  function set(values: Partial<UpdateStatus>) {
    state = { ...state, ...values }
    changed(state)
  }

  async function check(auto: boolean, signal: AbortSignal) {
    manifest = undefined
    plan = undefined
    set({ phase: 'checking', message: undefined, bytes: undefined, done: undefined, next: undefined, notes: undefined, full: false })
    manifest = await latest(version, key, signal)
    if (!manifest) return set({ phase: 'current' })
    set({ phase: 'available', next: manifest.version, notes: manifest.notes })
    if (!auto) await prepare(signal)
  }

  async function prepare(signal: AbortSignal) {
    if (!manifest) return
    set({ phase: 'planning' })
    await ensureFolder(source)
    plan = await planUpdate(source, mode, manifest.version, manifest[mode], signal)
    set({ phase: 'planned', bytes: plan.download, full: plan.download === plan.target.size })
  }

  async function command(action: UpdateCommand, auto = false) {
    if (!key || action === 'status' || confirming) return state
    if (action === 'cancel') {
      transfer?.abort()
      return state
    }
    if (action === 'auto') {
      try {
        if (state.automatic) await disk.writeFile(prefs, '', { flag: 'wx' })
        else await disk.unlink(prefs)
        set({ automatic: !state.automatic })
      } catch { dialog.showErrorBox('设置未保存', '请检查数据目录的写入权限。') }
      return state
    }
    if (transfer) return state
    const task = new AbortController()
    transfer = task
    try {
      if (action === 'manual') {
        await shell.openExternal(releases + 'latest')
      } else if (action === 'check' && ['idle', 'current', 'failed', 'available'].includes(state.phase)) {
        if (state.phase === 'available') await prepare(task.signal)
        else await check(auto, task.signal)
      } else if (action === 'download' && state.phase === 'planned' && plan) {
        if (state.full || plan.download >= plan.target.size * 0.8) {
          confirming = true
          const result = await dialog.showMessageBox({
            type: 'warning', title: '确认下载', buttons: ['取消', '继续下载'], defaultId: 0, cancelId: 0,
            message: state.full ? '需要下载完整更新包' : '本次更新接近完整包大小',
            detail: '预计下载 ' + (plan.download / 1048576).toFixed(2) + ' MiB。取消后会保留当前版本。'
          })
          confirming = false
          if (!result.response) return state
        }
        set({ phase: 'downloading', done: 0 })
        const folder = join(base, plan.target.indexHash)
        await ensureFolder(base)
        await ensureFolder(folder)
        if (await plain(join(folder, 'journal'))) throw new Error('存在未恢复的升级。')
        await assemble(plan, folder, task.signal, done => set({ done }))
        set({ phase: 'ready' })
      } else if (action === 'install' && state.phase === 'ready' && plan) {
        if (busy()) {
          dialog.showErrorBox('请稍后升级', '请等待回复或保存完成，再重启升级。')
          return state
        }
        confirming = true
        const result = await dialog.showMessageBox({ type: 'question', title: '重启升级',
          message: '现在退出桌宠并安装 ' + state.next + ' 吗？', detail: '请先保存正在编辑的内容。群聊连接会断开。',
          buttons: ['稍后', '重启升级'], defaultId: 0, cancelId: 0 })
        confirming = false
        if (result.response && !busy()) {
          set({ phase: 'installing' })
          if (mode === 'installed') {
            await disk.writeFile(join(base, plan.target.indexHash, 'applied-' + state.next), '', { flag: 'a' })
          }
          await restart(plan, join(base, plan.target.indexHash))
        }
      }
    } catch (error) {
      const message = error instanceof RangeErrorResponse ? error.message :
        error instanceof Error && /签名|校验|目录|已变化|恢复|缺少/.test(error.message) &&
        !('code' in error) ? error.message : '请检查网络和磁盘空间，或前往发布页。'
      if (task.signal.aborted) set({ phase: 'idle', message: '已暂停，可重新检查并继续。' })
      else if (auto) set({ phase: 'idle' })
      else set({ phase: 'failed', message })
    } finally {
      transfer = undefined
      confirming = false
    }
    return state
  }

  if (key) {
    void (async () => {
      if (await plain(prefs)) set({ automatic: false })
      // Delete only completed workspaces, never a pending transaction or user data.
      if (await plain(base, true)) {
        for (const name of await disk.readdir(base)) {
          if (!/^[a-f0-9]{64}$/.test(name)) continue
          const dir = join(base, name)
          if (!await plain(dir, true) || await plain(join(dir, 'journal'))) continue
          if (await plain(join(dir, 'complete')) || (mode === 'installed' && await plain(join(dir, 'applied-' + version)))) {
            await disk.rm(dir, { recursive: true, force: true })
          }
        }
      }
    })().catch(() => {})
    const timer = setTimeout(() => {
      if (state.automatic && state.phase === 'idle') void command('check', true)
    }, 12000)
    app.once('before-quit', () => { clearTimeout(timer); transfer?.abort() })
  }
  return { command, status: () => state }
}
