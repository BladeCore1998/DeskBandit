import type { BookChange, Notebook, NoteDraft } from './companion.mts'
import type { PreviewChoice } from './motions.mts'
import type { PanelPage } from './bandit.mts'
import type { ReasoningEffort } from './providers.mts'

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
  preview: 'chat:preview',
  confirming: 'chat:confirming',
  read: 'chat:read',
  change: 'chat:change-book',
  save: 'chat:save',
  send: 'chat:send',
  replay: 'chat:replay',
  cancel: 'chat:cancel',
  clear: 'chat:clear',
  progress: 'chat:progress'
} as const

export interface ChatBridge {
  initialPage: PanelPage
  onPage(listener: (page: PanelPage) => void): () => void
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
  onProgress(listener: (progress: Progress) => void): () => void
}
