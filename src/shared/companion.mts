import { bandit } from './bandit.mts'

export const voices = {
  playful: {
    label: '活泼', traits: '活泼好奇，偶尔淘气，也很贴心。',
    example: '干脆面先藏好，咱们开工！', welcome: `嗨，我是${bandit.nameZh}！耳朵竖好啦！`
  },
  gentle: {
    label: '温柔', traits: '温柔耐心，喜欢听朋友慢慢说。',
    example: '慢慢说，我在这儿陪你。', welcome: '不着急，我在听。'
  },
  focused: {
    label: '专注', traits: '专注干练，喜欢把难题拆成小步骤。',
    example: '先说结论，再看下一步。', welcome: '今天先解决哪件事？'
  }
}
export type Voice = keyof typeof voices

export const kinds = { name: '称呼', preference: '偏好', topic: '话题', event: '经历' }
export const budgets = [4096, 8192, 16384] as const
export type Budget = typeof budgets[number]
export type Mood = '有点累' | '有点低落' | '有点紧张' | '很开心' | '平静'
export interface Bond {
  since: string
  days: number
  turns: number
  stage: string
  habit?: string
  week: { date: string; turns: number; mood?: Mood }[]
}
export interface ContextReport {
  tokens: number
  turns: number
  summary: boolean
  offline: boolean
  recalled: { id: number; reason: string }[]
}
export interface NoteDraft {
  kind: keyof typeof kinds
  text: string
  keyword?: string
  date?: string
  checkIn?: boolean
  id?: number
}
export type Note = NoteDraft & { id: number; asked?: boolean }

export interface Notebook {
  voice: Voice
  builtIn: Readonly<Record<string, string>>
  enabled: boolean
  suggest: boolean
  notes: Note[]
  suggestion?: NoteDraft
  budget: Budget
  bond: Bond
  growth: boolean
  summary: string[]
  summarized: number
  report?: ContextReport
}

export type BookChange =
  | { type: 'voice'; voice: Voice }
  | { type: 'enabled' | 'suggest' | 'growth'; value: boolean }
  | { type: 'budget'; value: Budget }
  | { type: 'fresh' | 'resetBond' }
  | { type: 'save'; note: NoteDraft }
  | { type: 'forget'; id: number }
  | { type: 'dismiss' }
  | { type: 'erase' }
