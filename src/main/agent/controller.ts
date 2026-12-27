import { app, ipcMain, safeStorage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { chatChannels, type ChatView, type Connection, type SettingsInput, type Progress } from '../../shared/chat.mts'
import { channels, type PetAction } from '../../shared/bandit.mts'
import type { BookChange } from '../../shared/companion.mts'
import type { Speech } from '../../shared/speech.mts'
import { Chat } from './chat.mts'
import { generate } from './generate'
import { updateConnection } from './settings.mts'
import { InputError } from './input-error.mts'

export function attachChat(pet: BrowserWindow, getPanel: () => BrowserWindow | undefined) {
  const folder = app.getPath('userData')
  const file = join(folder, 'config.json')
  let connection: Connection | undefined
  let chat: Chat | undefined
  let notice = ''
  let saving = false
  let latestSpeech: Speech | undefined

  function notify(progress: Progress, speech?: Speech) {
    latestSpeech = progress.activity === 'done' ? speech : undefined
    const panel = getPanel()
    if (panel && !panel.isDestroyed()) panel.webContents.send(chatChannels.progress, progress)
    if (!pet.isDestroyed()) {
      const { activity } = progress
      pet.webContents.send(channels.activity, speech ? { activity, speech } : activity)
    }
  }

  function session() {
    if (!chat) {
      chat = new Chat(join(folder, 'deskbandit.db'), generate, notify)
      if (connection) chat.configure(connection)
    }
    return chat
  }

  async function load() {
    try {
      const data = JSON.parse(await readFile(file, 'utf8'))
      const { baseURL, model, sharePet, reasoningEffort, sealed } = data
      const saved = updateConnection({ baseURL, model, sharePet, reasoningEffort })
      if (sealed) {
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))
        const secret = JSON.parse(result)
        if (saved.baseURL !== secret.baseURL) throw new Error()
        saved.key = secret.key
      }
      connection = saved
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') notice = '无法读取已保存的连接，请重新设置。'
    }
  }
  const ready = load()

  async function save(input: SettingsInput) {
    if (saving || session().progress.turn) throw new InputError('请先等当前操作结束。')
    const next = updateConnection(input, connection)
    const { key, ...settings } = next
    saving = true
    try {
      let sealed: string | undefined
      if (key && await safeStorage.isAsyncEncryptionAvailable()) {
        const buffer = await safeStorage.encryptStringAsync(JSON.stringify({ baseURL: settings.baseURL, key }))
        sealed = buffer.toString('base64')
      }
      await writeFile(file + '.tmp', JSON.stringify({ ...settings, sealed }), { mode: 0o600 })
      await rename(file + '.tmp', file)
      notice = key && !sealed ? '系统加密不可用，密钥仅在本次运行中有效。' : ''
      connection = next
      session().configure(next)
      return view()
    } catch {
      throw new InputError('未能加密密钥或保存设置，请检查系统存储。')
    } finally {
      saving = false
    }
  }

  function view(): ChatView {
    const { baseURL, model, sharePet, key, reasoningEffort } = connection ?? {}
    return {
      settings: baseURL && model ? { baseURL, model, reasoningEffort, sharePet: !!sharePet, hasKey: !!key } : undefined,
      turns: session().history(), progress: session().progress, notice, notebook: session().notebook()
    }
  }

  function handle<T>(channel: string, action: (input: T) => unknown) {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, input: T) => {
      const panel = getPanel()
      if (!panel || panel.isDestroyed() || panel.webContents !== event.sender ||
          event.senderFrame !== panel.webContents.mainFrame) throw new Error('窗口无权访问对话。')
      await ready
      try {
        return await action(input)
      } catch (error) {
        if (error instanceof InputError) throw error
        throw new Error('无法访问本地对话记录，请检查存储空间。')
      }
    })
  }
  handle(chatChannels.read, view)
  ipcMain.on(channels.checkIn, async event => {
    if (event.sender !== pet.webContents || event.senderFrame !== pet.webContents.mainFrame) return
    await ready
    if (!connection || pet.isDestroyed() || !pet.isVisible() || getPanel() || saving) return
    try {
      const text = session().checkIn()
      if (text) pet.webContents.send(channels.activity, {
        activity: 'done', speech: { lines: [{ action: 'rub', text }], more: false }
      })
    } catch { /* Startup stays available even if the local book cannot be opened. */ }
  })
  ipcMain.on(channels.voice, async event => {
    if (event.sender !== pet.webContents || event.senderFrame !== pet.webContents.mainFrame) return
    await ready
    if (pet.isDestroyed()) return
    try {
      pet.webContents.send(channels.voice, session().notebook().voice)
    } catch {
      pet.webContents.send(channels.voice, 'playful')
    }
  })
  handle(chatChannels.change, (action: BookChange) => {
    if (saving) throw new InputError('请等连接设置保存完成。')
    session().change(action)
    const next = view()
    if (action.type === 'voice' && !pet.isDestroyed()) {
      pet.webContents.send(channels.voice, next.notebook.voice)
    }
    if (action.type === 'save' && !pet.isDestroyed()) {
      pet.webContents.send(channels.activity, 'noted')
    }
    return next
  })
  handle(chatChannels.save, save)
  handle(chatChannels.send, (text: string) => {
    if (saving || typeof text !== 'string') throw new InputError('暂时无法发送。')
    return session().send(text)
  })
  handle(chatChannels.cancel, () => chat?.cancel())
  // Replays only use the last completed, validated excerpt. The panel cannot
  // supply arbitrary lines and we never issue another model request.
  handle(chatChannels.replay, () => {
    if (latestSpeech && !pet.isDestroyed()) {
      if (!pet.isVisible()) pet.showInactive()
      pet.webContents.send(channels.activity, { activity: 'done', speech: latestSpeech, replay: true })
    }
  })
  handle(chatChannels.clear, () => {
    session().clear()
    return view()
  })
  app.once('will-quit', () => chat?.close())
  return (action: PetAction) => {
    if (connection?.sharePet) {
      try { session().observe(action) } catch { /* Local pet actions still work without the database. */ }
    }
  }
}
