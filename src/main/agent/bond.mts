import type { PetAction } from '../../shared/bandit.mts'
import type { Bond, Mood, Note } from '../../shared/companion.mts'
import { privateRequest, sensitive } from './context.mts'

// Dates are local calendar days, so crossing midnight and DST both work.
export function localDay(now = Date.now(), offset = 0) {
  const date = new Date(now)
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() + offset)).toISOString().slice(0, 10)
}

const relativeDays = { 大前天: -3, 前天: -2, 昨天: -1, 今天: 0, 今晚: 0, 明天: 1, 明早: 1, 明晚: 1, 后天: 2, 大后天: 3 }

// Use the same calendar rules when proposing a date and recalling it.
export function mentionedDay(text: string, today: string): string | undefined {
  const date = text.match(/(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日|号)?/)
  if (date) {
    const year = date[1] ?? String(Number(today.slice(0, 4)) + (text.includes('去年') ? -1 : text.includes('明年') ? 1 : 0))
    const day = [year, date[2].padStart(2, '0'), date[3].padStart(2, '0')].join('-')
    return validDay(day) ? day : undefined
  }
  if (/去年的?今天/.test(text)) {
    const day = Number(today.slice(0, 4)) - 1 + today.slice(4)
    return validDay(day) ? day : undefined
  }
  const shift = (offset: number) => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10)
  const week = text.match(/(上|本|这|下)(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/)
  if (week) {
    const weekday = (new Date(today).getUTCDay() + 6) % 7
    const requested = '一二三四五六日'.indexOf(week[2].replace('天', '日'))
    return shift(requested - weekday + (week[1] === '下' ? 7 : week[1] === '上' ? -7 : 0))
  }
  const delta = text.match(/(\d{1,3}|[一二三四五六七八九十两])天(前|后)/)
  if (delta) {
    const days = Number(delta[1]) || '〇一二三四五六七八九十'.indexOf(delta[1].replace('两', '二'))
    if (days > 0) return shift(delta[2] === '前' ? -days : days)
  }
  const relative = Object.keys(relativeDays).find(day => text.includes(day)) as keyof typeof relativeDays | undefined
  return relative && shift(relativeDays[relative])
}

export function eventDay(text: string, now = Date.now()) {
  const today = localDay(now)
  return mentionedDay(text, today) ?? today
}

export function validDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

type Day = Bond['week'][number]
export interface Growth {
  since: string
  last: string
  days: number
  turns: number
  recent: Day[]
  actions: Partial<Record<PetAction, number>>
}

export function emptyGrowth(): Growth {
  return { since: '', last: '', days: 0, turns: 0, recent: [], actions: {} }
}

function moodOf(question: string): Mood | undefined {
  if (question.length > 100 || sensitive.test(question) || privateRequest.test(question) ||
      /[“「"？?]|如果|不再|假如|他|她|昨天|以前/.test(question)) return
  // Only explicit, first-person statements. Never infer diagnoses or use
  // assistant sentiment, role-play, or a question as a mood signal.
  const value = /(?:^|[，。！, ])(?:今天|这几天|最近|现在)?我(?:今天|最近|现在|感觉|觉得|心情|有点|有些|特别|真的|好|太|很|非常|挺|超级|实在|比较|真|真是)*(不开心|难过|低落|沮丧|疲惫|累|紧张|焦虑|高兴|开心|兴奋|平静|放松)/.exec(question)?.[1]
  if (!value) return
  if (/不开心|难过|低落|沮丧/.test(value)) return '有点低落'
  if (/累|疲惫/.test(value)) return '有点累'
  if (/紧张|焦虑/.test(value)) return '有点紧张'
  return /平静|放松/.test(value) ? '平静' : '很开心'
}

export function recordTurn(growth: Growth, question: string, now = Date.now()) {
  const date = localDay(now)
  growth.since ||= date
  growth.turns++
  if (date > growth.last) {
    growth.days++
    growth.last = date
  }
  const day = growth.recent.find(d => d.date === date) ?? { date, turns: 0 }
  day.turns++
  day.mood = moodOf(question) ?? day.mood
  growth.recent = [day, ...growth.recent.filter(d => d.date !== date && d.date >= localDay(now, -6))].slice(0, 7)
}

const labels: Record<PetAction, string> = { pet: '摸头', dance: '跳舞', feed: '投喂', sleep: '打盹', wake: '叫醒' }

export function relationship(growth: Growth, sharePet: boolean, now = Date.now()): Bond {
  const { since, days, turns, actions } = growth
  const stage = days >= 30 && turns >= 60 ? '默契老友' : days >= 7 && turns >= 14 ? '熟悉的伙伴' :
    days >= 2 && turns >= 4 ? '渐渐熟悉' : '初相识'
  const favorite = (Object.keys(actions) as PetAction[]).sort((a, b) => actions[b]! - actions[a]!)[0]
  const habit = sharePet && actions[favorite]! >= 3 ? labels[favorite] : undefined
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = localDay(now, i - 6)
    return growth.recent.find(d => d.date === date) ?? { date, turns: 0 }
  })
  return { since, days, turns, stage, habit, week }
}

export function bondPrompt(bond: Bond) {
  if (!bond.days && !bond.habit) return ''
  const feelings = bond.week.slice(-2).filter(d => d.mood).map(d => d.date + '自述' + d.mood)
  return [
    `相处阶段：${bond.stage}。已聊天 ${bond.days} 天，共 ${bond.turns} 轮。初识时别假装亲密，熟悉后可以自然接续共同经历。无需报数或要求用户陪伴。`,
    bond.habit && '过去常见互动是' + bond.habit + '，不代表刚发生。',
    feelings.length && '仅供调整语气：' + feelings.join('、') + '。心情可能已变化，以当下为准，别贴标签。'
  ].filter(Boolean).join('\n')
}

export function dueEvent(notes: Note[], today: string) {
  return notes.filter(n => {
    if (n.kind !== 'event' || !n.date || !n.keyword || !n.checkIn || n.asked) return false
    const days = (Date.parse(today) - Date.parse(n.date)) / 86400000
    return days >= 1 && days <= 14
  }).sort((a, b) => b.date!.localeCompare(a.date!))[0]
}
