import type { BookChange, Notebook, NoteDraft } from './companion.mts'
import type { PreviewChoice } from './motions.mts'
import type { PanelPage } from './bandit.mts'
import type { ReasoningEffort } from './providers.mts'
import type { RoomCapabilities, RoomJoin, RoomPost, RoomEvent, RoomPage, RoomSummary } from './room.mts'
import type { RoomInvitation } from './room-invite.mts'

export interface Connection {
  baseURL: string
  model: string
  key: string
  reasoningEffort?: ReasoningEffort
  sharePet: boolean
}

export interface Turn {
  question: string
  answer: string
}

export type Activity = 'idle' | 'thinking' | 'replying' | 'done' | 'error'
export interface Progress {
  activity: Activity
  turn?: Turn
  error?: string
  retry?: string
}

export type Settings = Omit<Connection, 'key'> & { hasKey: boolean }
export type SettingsInput = Omit<Connection, 'key'> & { key?: string }

export interface ChatView {
  notebook: Notebook
  settings?: Settings
  turns: Turn[]
  progress: Progress
  notice?: string
}

export const chatChannels = {
  page: 'chat:page',
  minimize: 'chat:minimize',
  close: 'chat:close',
  preview: 'chat:preview',
  confirming: 'chat:confirming',
  read: 'chat:read',
  change: 'chat:change-book',
  save: 'chat:save',
  send: 'chat:send',
  replay: 'chat:replay',
  cancel: 'chat:cancel',
  clear: 'chat:clear',
  joinRoom: 'room:join',
  roomList: 'room:local-list',
  roomHistory: 'room:local-history',
  clearRoomHistory: 'room:clear-history',
  copyInvitation: 'room:copy-invitation',
  rotateCode: 'room:rotate-code',
  invitation: 'room:invitation',
  takeInvitation: 'room:take-invitation',
  checkRoom: 'room:check',
  postRoom: 'room:post',
  leaveRoom: 'room:leave',
  roomVisible: 'room:visible',
  roomEvent: 'room:event',
  progress: 'chat:progress'
} as const

export type ChatPage = PanelPage | 'room'

export interface ChatBridge {
  initialPage: ChatPage
  onPage(listener: (page: ChatPage) => void): () => void
  minimize(): void
  close(): void
  preview(motion: PreviewChoice): void
  onPreviewChanged(handler: (motion: PreviewChoice) => void): () => void
  setConfirming(waiting: boolean): void
  read(): Promise<ChatView>
  save(input: SettingsInput): Promise<ChatView>
  send(text: string): Promise<NoteDraft | undefined>
  replay(): Promise<void>
  change(action: BookChange): Promise<ChatView>
  cancel(): Promise<void>
  clear(): Promise<ChatView>
  joinRoom(input: RoomJoin): Promise<void>
  roomList(): Promise<RoomSummary[]>
  roomHistory(key: string, before?: number): Promise<RoomPage>
  clearRoomHistory(key: string): Promise<void>
  copyInvitation(codeOnly?: boolean): Promise<void>
  rotateCode(pair: number, code: string): Promise<void>
  onInvitation(listener: () => void): () => void
  takeInvitation(): Promise<RoomInvitation | undefined>
  checkRoom(address: string): Promise<RoomCapabilities>
  postRoom(pair: number, post: RoomPost): Promise<void>
  leaveRoom(): Promise<void>
  setRoomVisible(visible: boolean): void
  onRoom(listener: (event: RoomEvent) => void): () => void
  onProgress(listener: (progress: Progress) => void): () => void
}
