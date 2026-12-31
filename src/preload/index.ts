import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { channels, type PetAction, type PetBridge, type PetSignal } from '../shared/bandit.mts'
import { chatChannels, type ChatBridge, type ChatPage, type Progress } from '../shared/chat.mts'
import type { PreviewChoice } from '../shared/motions.mts'
import type { Voice } from '../shared/companion.mts'
import type { RoomEvent } from '../shared/room.mts'
import { isPage, isSheet, type SheetBridge } from '../shared/shortcuts.mts'
import { updateChannels } from '../shared/updates.mts'

const requested = process.argv.find(arg => arg.startsWith('--deskbandit-page='))?.split('=')[1]
const page = isPage(requested) || requested === 'room' ? requested : undefined
const sheet = process.argv.find(arg => arg.startsWith('--deskbandit-sheet='))?.split('=')[1]

function subscribe<T>(channel: string, handler: (value: T) => void) {
  const listener = (_: IpcRendererEvent, value: T) => handler(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.off(channel, listener)
}

const pet: PetBridge = {
  drag: phase => ipcRenderer.send(channels.drag, phase),
  beginWalk: motion => ipcRenderer.invoke(channels.beginWalk, motion),
  walk: frame => ipcRenderer.send(channels.walk, frame),
  onEdge: handler => subscribe(channels.edge, handler),
  onSheetOpen: handler => subscribe(channels.sheetOpen, handler),
  setInteractive: value => ipcRenderer.send(channels.interactive, value),
  onCursor: handler => subscribe(channels.cursor, handler),
  openSheet: kind => ipcRenderer.send(channels.sheet, kind),
  onShortcuts: handler => subscribe(channels.shortcuts, handler),
  openChat: page => ipcRenderer.send(channels.chat, page),
  onPreview: handler => subscribe<PreviewChoice>(channels.preview, handler),
  previewChanged: motion => ipcRenderer.send(channels.previewState, motion),
  onConfirming: handler => subscribe<boolean>(channels.confirming, handler),
  observe: action => ipcRenderer.send(channels.observed, action),
  onActivity: handler => subscribe<PetSignal>(channels.activity, handler),
  checkIn: () => ipcRenderer.send(channels.checkIn),
  onVoice(handler) {
    const off = subscribe<Voice>(channels.voice, handler)
    ipcRenderer.send(channels.voice)
    return off
  },
  onAction(handler) {
    const listener = (_: IpcRendererEvent, action: PetAction, count?: number) => handler(action, count)
    ipcRenderer.on(channels.action, listener)
    return () => ipcRenderer.off(channels.action, listener)
  }
}

const chat: ChatBridge = {
  initialPage: page ?? 'chat',
  onPage: listener => subscribe<ChatPage>(chatChannels.page, listener),
  minimize: () => ipcRenderer.send(chatChannels.minimize),
  close: () => ipcRenderer.send(chatChannels.close),
  preview: motion => ipcRenderer.send(chatChannels.preview, motion),
  onPreviewChanged: handler => subscribe<PreviewChoice>(channels.previewState, handler),
  setConfirming: waiting => ipcRenderer.send(chatChannels.confirming, waiting),
  read: () => ipcRenderer.invoke(chatChannels.read),
  save: input => ipcRenderer.invoke(chatChannels.save, input),
  change: action => ipcRenderer.invoke(chatChannels.change, action),
  send: text => ipcRenderer.invoke(chatChannels.send, text),
  replay: () => ipcRenderer.invoke(chatChannels.replay),
  cancel: () => ipcRenderer.invoke(chatChannels.cancel),
  clear: () => ipcRenderer.invoke(chatChannels.clear),
  joinRoom: input => ipcRenderer.invoke(chatChannels.joinRoom, input),
  roomList: () => ipcRenderer.invoke(chatChannels.roomList),
  roomHistory: (key, before) => ipcRenderer.invoke(chatChannels.roomHistory, { key, before }),
  clearRoomHistory: key => ipcRenderer.invoke(chatChannels.clearRoomHistory, key),
  copyInvitation: codeOnly => ipcRenderer.invoke(chatChannels.copyInvitation, codeOnly),
  rotateCode: (pair, code) => ipcRenderer.invoke(chatChannels.rotateCode, { pair, code }),
  onInvitation: listener => subscribe(chatChannels.invitation, listener),
  takeInvitation: () => ipcRenderer.invoke(chatChannels.takeInvitation),
  checkRoom: address => ipcRenderer.invoke(chatChannels.checkRoom, address),
  postRoom: (pair, post) => ipcRenderer.invoke(chatChannels.postRoom, { pair, post }),
  leaveRoom: () => ipcRenderer.invoke(chatChannels.leaveRoom),
  setRoomVisible: visible => ipcRenderer.send(chatChannels.roomVisible, visible),
  onRoom: listener => subscribe<RoomEvent>(chatChannels.roomEvent, listener),
  onProgress: handler => subscribe<Progress>(chatChannels.progress, handler)
}

if (isSheet(sheet)) {
  const controls: SheetBridge = {
    kind: sheet,
    petHidden: process.argv.includes('--deskbandit-pet-hidden'),
    confirmExit: process.argv.includes('--deskbandit-confirm-exit'),
    software: process.argv.includes('--deskbandit-software'),
    update: command => ipcRenderer.invoke(updateChannels.command, command),
    onUpdate: listener => subscribe(updateChannels.status, listener),
    choose: index => ipcRenderer.send(channels.choose, index)
  }
  contextBridge.exposeInMainWorld('banditSheet', controls)
} else if (page) {
  contextBridge.exposeInMainWorld('banditChat', chat)
} else {
  contextBridge.exposeInMainWorld('deskBandit', pet)
}
