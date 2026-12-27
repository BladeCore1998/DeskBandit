import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Note } from '../../shared/companion.mts'
import { mentionedDay } from './bond.mts'

// The packaged main bundle lives in out/main. Tests load this module directly.
function load() {
  const root = typeof __dirname === 'string' ? join(__dirname, '../..') : join(import.meta.dirname, '../../..')
  const folder = join(root, 'resources/recall')
  const vocab: Record<string, number> = JSON.parse(readFileSync(join(folder, 'tokenizer.json'), 'utf8')).model.vocab
  const data = readFileSync(join(folder, 'model.safetensors'))
  const header = Number(data.readBigUInt64LE(0))
  const { embeddings } = JSON.parse(data.toString('utf8', 8, 8 + header))
  const [rows, size] = embeddings.shape
  if (size !== 256 || rows !== Object.keys(vocab).length || embeddings.dtype !== 'F16' ||
      data.length !== 8 + header + 2 * rows * size) throw new Error('Invalid local embedding table')
  const weights = new Float16Array(data.buffer, data.byteOffset + 8 + header, rows * size)
  return { vocab, weights, size }
}

let model: ReturnType<typeof load> | null | undefined

function encoder() {
  if (model === undefined) {
    try { model = load() } catch { model = null } // Exact matches still work without the assets.
  }
  return model
}

export function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '')
}

// Keep content words prominent in short personal questions. WordPiece tags
// continuation pieces of a Latin word with ##, and splits Han characters.
function vector(text: string, table: NonNullable<typeof model>) {
  const { vocab, weights, size } = table
  const out = new Float32Array(size)
  const words = text.normalize('NFKC').toLowerCase()
    .replace(/记不记得|还记得|知道吗|怎么样|什么|叫什么|叫做|那个|我家|我们|最近|以前|喜欢|[你我的是了啊呀呢吧吗]/g, ' ')
    .match(/\p{Script=Han}|[a-z0-9]+/gu) ?? []
  for (const word of words) {
    let start = 0
    while (start < word.length) {
      let end = word.length
      let token = ''
      while (end > start) {
        token = (start ? '##' : '') + word.slice(start, end)
        if (Object.hasOwn(vocab, token)) break
        end--
      }
      if (end === start) break
      const offset = vocab[token] * size
      for (let i = 0; i < size; i++) out[i] += weights[offset + i]
      start = end
    }
  }
  return out
}

function cosine(a: Float32Array, b: Float32Array) {
  let ab = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i]
    aa += a[i] * a[i]
    bb += b[i] * b[i]
  }
  return ab / Math.sqrt(aa * bb) || 0
}

// A few multi-character nicknames lose their meaning when split into Han
// characters. Match them explicitly alongside the general vector search.
const aliases = [
  /毛孩|宠物|猫|狗|喵星人|汪星人/, /咖啡|冰美式|拿铁|卡布奇诺/,
  /面试|面谈|应聘|求职|找工作/, /考试|考核|备考|应试/, /生日|生辰|诞辰/,
  /加班|熬夜赶工|忙到半夜/, /健身|锻炼|运动|撸铁/, /旅行|出游|旅游|度假/
]

export interface Hit {
  note: Note
  reason: '常用' | '关键词' | '语义' | '日期' | '问候'
  score: number
}

export function recall(notes: Note[], question: string, today: string, checkInId?: number) {
  const common: Hit[] = [], matched: Hit[] = []
  const q = normalize(question)
  const requested = mentionedDay(question, today)
  const byDate = /记得|记不记|想起|回顾|发生|安排|计划|哪件|什么事|有什么|做了什么|去哪|经历|特别|纪念日|那天|日程/.test(q)
  const table = notes.some(n => n.keyword) ? encoder() : undefined
  const query = table && vector(question.slice(0, 512), table)
  for (const note of notes) {
    if (note.kind === 'name' || note.kind === 'preference') {
      common.push({ note, reason: '常用', score: 2 })
      continue
    }
    const keyword = normalize(note.keyword ?? '')
    const text = normalize(note.text)
    if (note.id === checkInId && note.kind === 'event') {
      matched.push({ note, reason: '问候', score: 1.4 })
      continue
    }
    if ((keyword && q.includes(keyword)) || (text.length > 1 && q.includes(text))) {
      matched.push({ note, reason: '关键词', score: 1.2 })
      continue
    }
    if (note.date && byDate) {
      const days = (Date.parse(today) - Date.parse(note.date)) / 86400000
      const anniversary = /纪念日/.test(q) && days > 0 && note.date.slice(5) === today.slice(5)
      if (note.date === requested || anniversary || (!requested && days > 0 && days <= 7 && /最近|上次|前几天|那天/.test(q))) {
        matched.push({ note, reason: '日期', score: note.date === requested || anniversary ? 1.1 : 0.56 - days / 100 })
        continue
      }
    }
    let score = aliases.some(re => re.test(q) && re.test(keyword + text)) ? 0.82 : 0
    if (query && table) {
      score = Math.max(score, cosine(query, vector(text, table)), cosine(query, vector(keyword, table)))
    }
    if (score >= 0.70) {
      matched.push({ note, reason: '语义', score })
    }
  }
  matched.sort((a, b) => b.score - a.score || (b.note.date ?? '').localeCompare(a.note.date ?? ''))
  const strong = matched.filter(hit => hit.reason !== '语义' || hit.score >= matched[0].score - 0.08)
  return {
    hits: [...common, ...strong.filter(m => m.note.kind === 'topic').slice(0, 3),
      ...strong.filter(m => m.note.kind === 'event').slice(0, 2)],
    offline: table !== null
  }
}
