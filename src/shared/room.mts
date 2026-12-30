import type { Gesture } from './speech.mts'
import type { RoomInvitation } from './room-invite.mts'

export interface RoomJoin extends RoomInvitation {
  pet: string
  name: string
  create?: boolean
  ai: boolean
  serverAI?: boolean
}

export interface RoomCapabilities {
  capacity: number
  serverAI: boolean
  dynamicAI: boolean
}

export interface RoomAccess {
  code: string
  inviteId: string
  roomId?: string
  owner: number
}

export interface Member {
  id: number
  name: string
  pet: string
  ai: boolean
  serverAI?: boolean
}

export interface Roster {
  type: 'room'
  pair: number
  capacity: number
  self: number
  members: Member[]
  access?: RoomAccess
}

export type RoomPost =
  | { type: 'chat'; text: string; ask: boolean; target?: number }
  | { type: 'sticker'; sticker: number }
  | { type: 'action'; action: Gesture }

export type RoomEntry = {
  id: number
  sender: number
  pair: number
} & (RoomPost | { type: 'ai'; replyTo: number; action: Gesture; text: string })

// Snapshot only the identities shown on this line. Seats can be reused, and
// the live roster contains invitation credentials that must stay out of SQLite.
export function roomLine(message: RoomEntry, roster: Roster) {
  const sender = roster.members.find(m => m.id === message.sender)!
  const targetPet = message.type === 'chat' && message.target
    ? roster.members.find(m => m.id === message.target)?.pet : undefined
  return { message, name: sender.name, pet: sender.pet, mine: sender.id === roster.self, targetPet }
}

export type RoomLine = ReturnType<typeof roomLine>
export type SavedRoomLine = RoomLine & { localId: number; time: number }
export interface RoomSummary {
  key: string
  number: number
  server: string
  dynamic: boolean
  count: number
  latest: SavedRoomLine
}
export interface RoomPage {
  entries: SavedRoomLine[]
  more: boolean
}

export interface ModelStatus {
  type: 'model'
  pair: number
  sender: number
  status: 'thinking' | 'idle' | 'limited' | 'failed'
}

export type AccessEvent =
  | { type: 'access'; pair: number; access: RoomAccess }
  | { type: 'code-error'; pair: number; reason: 'owner' | 'stale' | 'taken' }

export type RoomEvent = Roster | RoomEntry | ModelStatus | AccessEvent
  | { type: 'history'; entries: SavedRoomLine[] }
  | { type: 'closed' | 'notice'; message: string }
  | { type: 'thinking'; busy: boolean }

// Wire IDs are stable even when an installation doesn't include the GIF pack.
export const stickers: Record<number, { label: string; action: Gesture }> = {
  1: { label: '接着舞', action: 'dance' },
  2: { label: '浣我什么事', action: 'shy' },
  3: { label: '搓手等瓜', action: 'rub' },
  4: { label: '我没偷吃', action: 'snack' },
  5: { label: '啊？', action: 'surprise' },
  6: { label: '憋不住了', action: 'giggle' },
  7: { label: '收到', action: 'greet' },
  8: { label: '我裂开了', action: 'surprise' },
  9: { label: '马上到', action: 'greet' },
  10: { label: '求求了', action: 'rub' },
  11: { label: '不听不听', action: 'shy' },
  12: { label: '抱一下', action: 'hug' },
  13: { label: '下班啦', action: 'happy' },
  14: { label: '脑子掉线', action: 'think' },
  15: { label: '呜呜呜', action: 'hug' },
  16: { label: '先睡为敬', action: 'doze' },
  17: { label: '班迪摇', action: 'dance' }
}

export const actions: Partial<Record<Gesture, string>> = {
  greet: '挥挥爪', hug: '抱一抱', dance: '跳支舞', happy: '比个心', giggle: '偷笑', doze: '道晚安'
}
