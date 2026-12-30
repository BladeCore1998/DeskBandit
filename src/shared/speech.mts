import type { Motion } from './motions.mts'

// Only cosmetic gestures are available to a model. In particular, a sleepy
// expression is separate from putting the desktop pet to sleep.
export const gestures = {
  reply: '自然说话、讲解',
  greet: '挥爪问候或道别',
  think: '托腮琢磨',
  rub: '搓爪期待',
  surprise: '惊喜地竖耳抬爪',
  proud: '叉腰夸奖、打气',
  happy: '开心地歪头冒爱心',
  giggle: '捂嘴偷笑',
  shy: '不好意思或道歉',
  hug: '张开双臂拥抱、安慰',
  dance: '跳摆爪舞庆祝',
  snack: '嚼一口干脆面',
  doze: '困倦点头、道晚安'
} satisfies Partial<Record<Motion, string>>

export type Gesture = keyof typeof gestures
export interface Line {
  action: Gesture
  text: string
}

export interface Speech {
  lines: Line[]
  more: boolean
  source?: string
}

export const demoLineMs = 3400
export const dialogue: Line[] = [
  { action: 'surprise', text: '咦，你听见了吗？' },
  { action: 'giggle', text: '是我尾巴里的干脆面在响。' },
  { action: 'hug', text: '分你一半。再送你一个抱抱！' }
]
