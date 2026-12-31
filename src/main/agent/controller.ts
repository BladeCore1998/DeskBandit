import { app, clipboard, ipcMain, safeStorage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { chatChannels, type ChatView, type Connection, type SettingsInput, type Progress } from '../../shared/chat.mts'
import { channels, type PetAction } from '../../shared/bandit.mts'
import type { BookChange } from '../../shared/companion.mts'
import type { Speech } from '../../shared/speech.mts'
import type { RoomJoin, RoomPost } from '../../shared/room.mts'
import { RoomClient } from '../room.mts'
import { checkRoom } from '../room-protocol.mts'
import { RoomSpeech } from './room-speech.mts'
import { Chat } from './chat.mts'
import { generate } from './generate'
import { updateConnection } from './settings.mts'
import { InputError } from './input-error.mts'

export function attachChat(pet: BrowserWindow, getPanel: () => BrowserWindow | undefined,
  alerts: { message(): void; clear(): void }) {
  const folder = app.getPath('userData')
  const file = join(folder, 'config.json')
  let connection: Connection | undefined
  let chat: Chat | undefined
  let notice = ''
  let saving = false
  let latestSpeech: Speech | undefined
  let roomSpeech: RoomSpeech | undefined

  function resetRoomSpeech() {
    if (roomSpeech && !pet.isDestroyed()) pet.webContents.send(channels.activity, 'room-ended')
    roomSpeech = undefined
  }

  const room = new RoomClient(generate, (event, roster) => {
    if (event.type === 'closed' || event.type === 'room') {
      resetRoomSpeech()
      if (event.type === 'closed') alerts.clear()
      if (roster && roster.members.length >= 2) roomSpeech = new RoomSpeech(roster)
    }
    const panel = getPanel()
    if (!panel || panel.isDestroyed()) return
    panel.webContents.send(chatChannels.roomEvent, event)
    if ('id' in event && roster && event.sender !== roster.self) alerts.message()
    const speech = roomSpeech?.receive(event)
    if (!speech || pet.isDestroyed() || !pet.isVisible() || chat?.progress.turn) return
    pet.webContents.send(channels.activity, { activity: 'done', speech, room: true })
  })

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
      if (panel !== getPanel() || panel.isDestroyed()) return
      try {
        return await action(input)
      } catch (error) {
        if (error instanceof InputError) throw error
        throw new Error('无法访问本地对话记录，请检查存储空间。')
      }
    })
  }
  handle(chatChannels.read, view)
  handle(chatChannels.copyInvitation, async (codeOnly: boolean) => {
    const link = codeOnly === true ? room.inviteCode : room.inviteLink
    try { await clipboard.writeText(link) }
    catch { throw new InputError('复制失败，请检查系统剪贴板后重试。') }
  })
  handle(chatChannels.checkRoom, checkRoom)
  handle(chatChannels.joinRoom, (input: RoomJoin) => {
    if (saving || chat?.progress.turn) throw new InputError('请先等当前操作结束。')
    room.join(input, connection, session().notebook().voice, session().rooms)
  })
  handle(chatChannels.roomList, () => session().rooms.list())
  handle(chatChannels.roomHistory, ({ key, before }: { key: string; before?: number }) => session().rooms.page(key, before))
  handle(chatChannels.clearRoomHistory, (key: string) => session().rooms.clear(key))
  handle(chatChannels.postRoom, ({ pair, post }: { pair: number; post: RoomPost }) => room.post(pair, post))
  handle(chatChannels.rotateCode, ({ pair, code }: { pair: number; code: string }) => room.rotateCode(pair, code))
  function leaveRoom() {
    alerts.clear()
    resetRoomSpeech()
    room.leave()
  }
  handle(chatChannels.leaveRoom, leaveRoom)
  ipcMain.on(channels.checkIn, async event => {
    if (pet.isDestroyed() || event.sender !== pet.webContents || event.senderFrame !== pet.webContents.mainFrame) return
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
    if (pet.isDestroyed() || event.sender !== pet.webContents || event.senderFrame !== pet.webContents.mainFrame) return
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
  app.once('will-quit', () => {
    room.leave()
    chat?.close()
  })
  function observe(action: PetAction) {
    if (connection?.sharePet) {
      try { session().observe(action) } catch { /* Local pet actions still work without the database. */ }
    }
  }
  return {
    observe, leaveRoom, inRoom: () => room.connected,
    busy: () => saving || chat?.progress.activity === 'thinking' || chat?.progress.activity === 'replying'
  }
}
