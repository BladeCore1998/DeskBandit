import type { Activity } from './chat.mts'
import type { Voice } from './companion.mts'
import type { EdgeMotion, PreviewChoice, Travel, TravelMotion } from './motions.mts'
import type { Speech } from './speech.mts'
import type { Play, Sheet } from './shortcuts.mts'

export const bandit = {
  name: 'Bandit',
  nameZh: '小迪',
  species: '小浣熊'
} as const

export const petActions = ['pet', 'feed', 'sleep', 'wake', 'dance'] as const
export type PetAction = typeof petActions[number]
export type PetActivity = Activity | 'noted'
export type PetSignal = PetActivity | 'room-ended' |
  { activity: 'replying' | 'done'; speech: Speech; replay?: boolean; room?: boolean }
export type PanelPage = 'chat' | 'album' | 'book'
export type DragPhase = 'start' | 'move' | 'end'

export const channels = {
  drag: 'pet:drag',
  beginWalk: 'pet:begin-walk',
  walk: 'pet:walk',
  edge: 'pet:edge',
  sheetOpen: 'pet:sheet-open',
  interactive: 'pet:interactive',
  cursor: 'pet:cursor',
  shortcuts: 'pet:shortcuts',
  sheet: 'pet:sheet',
  choose: 'pet:choose',
  chat: 'pet:chat',
  preview: 'pet:preview',
  previewState: 'pet:preview-state',
  confirming: 'pet:confirming',
  activity: 'pet:activity',
  voice: 'pet:voice',
  checkIn: 'pet:check-in',
  observed: 'pet:observed',
  action: 'pet:action'
} as const

export interface PetBridge {
  drag(phase: DragPhase): void
  beginWalk(motion: TravelMotion): Promise<Travel>
  walk(frame: number | null): void
  onEdge(handler: (edge: EdgeMotion) => void): () => void
  onSheetOpen(handler: (open: boolean) => void): () => void
  setInteractive(value: boolean): void
  onCursor(handler: (point: { x: number; y: number } | null) => void): () => void
  openSheet(kind: Sheet): void
  onShortcuts(handler: () => void): () => void
  openChat(page?: PanelPage): void
  onPreview(handler: (motion: PreviewChoice) => void): () => void
  previewChanged(motion: PreviewChoice): void
  onConfirming(handler: (waiting: boolean) => void): () => void
  observe(action: PetAction): void
  onActivity(handler: (signal: PetSignal) => void): () => void
  onVoice(handler: (voice: Voice) => void): () => void
  checkIn(): void
  onAction(handler: Play): () => void
}
