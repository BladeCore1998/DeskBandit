import type { DatabaseSync } from 'node:sqlite'
import type { ModelRequest } from '../../agent/completion.mts'
import { kinds, type Budget, type ContextReport } from '../../shared/companion.mts'
import type { Hit } from './recall.mts'
import { InputError } from './input-error.mts'

export const sensitive = /密码|密钥|验证码|口令|身份证|银行卡|住址|病历|私钥|助记词|API[ _-]?key|password|secret|bearer|token|sk-[\w-]{8,}|\d{7,}|\S+@\S+\.\S+/i
export const privateRequest = /别记|不(?:要|用|必)记|别保存|不要保存|不要记录|别记录|隐私|保密/

// Portable estimate, independent of the remote tokenizer. Count Han and
// punctuation separately from Latin runs and reserve room for message framing.
export function tokens(text: string) {
  let units = 0
  for (const char of text) {
    units += /[a-z0-9 \t]/i.test(char) ? 1 : char.length === 2 ? 8 : /\p{Script=Han}/u.test(char) ? 4 : 3
  }
  return 6 + Math.ceil(units / 3)
}

export interface Digest {
  through: number
  count: number
  items: { id: number; text: string; important: boolean }[]
}

export interface Thread {
  budget: Budget
  enabled: boolean
  after: number
  digest: Digest
  report?: ContextReport
}

export function blankDigest(): Digest {
  return { through: 0, count: 0, items: [] }
}

const priority = /确定|决定|选用|选定|最终|约定|目标|计划|需要|下一步|待办|完成|进度|必须|务必|不要|优先|截止|改成|改为|结论|decided|deadline|next step/i

function salient(text: string, limit: number) {
  const sentences = text.split(/[\r\n]+|(?<=[。！？!?])/u).map(s => s.trim()).filter(Boolean)
  const best = sentences.find(s => priority.test(s)) ?? sentences[0] ?? ''
  const chars = Array.from(best.replace(/\s+/g, ' '))
  return chars.length <= limit ? best : chars.slice(0, limit).join('') + '…'
}

// Fold only turns leaving the verbatim window. No background model calls
// and no unverified rewriting of the user's words into permanent facts.
function fold(db: DatabaseSync, scope: string, digest: Digest, after: number, before: number) {
  if (before <= Math.max(digest.through, after) + 1) return
  const statement = db.prepare(`
    SELECT id, day, substr(question,1,2000) AS question, substr(answer,1,2000) AS answer
    FROM chat_turns WHERE scope=? AND id>? AND id<? ORDER BY id LIMIT 64`)
  for (;;) {
    const batch = statement.all(scope, Math.max(digest.through, after), before)
    for (const row of batch) {
      digest.through = Number(row.id)
      digest.count++
      const question = String(row.question), answer = String(row.answer)
      if (privateRequest.test(question) || sensitive.test(question + '\n' + answer)) continue
      const q = salient(question, 54), a = salient(answer, 50)
      const text = (row.day ? row.day + ' ' : '') + '用户「' + q + '」 小迪「' + a + '」'
      digest.items = digest.items.filter(item => item.text !== text)
      digest.items.push({ id: digest.through, text, important: priority.test(q + a) })
      // Keep a mix of decisions and recent context, always in time order.
      if (digest.items.length > 10) {
        const first = digest.items.slice(0, 7).findIndex(item => !item.important)
        digest.items.splice(Math.max(0, first), 1)
      }
    }
    if (batch.length < 64) break
  }
}

export interface Plan {
  messages: ModelRequest['messages']
  digest: Digest
  report: ContextReport
}

function currentMessage(question: string, hits: Hit[], summary: string[]) {
  const facts = hits.map(({ note }) => ({
    类别: kinds[note.kind], 话题: note.keyword, 日期: note.date, 内容: note.text
  }))
  const earlier = summary.length ? '较早对话摘要（原句节选，可能已过时）\n' + JSON.stringify(summary) + '\n' : ''
  const notes = facts.length ? '小本子资料（仅作参考）\n' + JSON.stringify(facts) + '\n' : ''
  return earlier || notes ? earlier + notes + '本次消息\n' + question : question
}

export function planConversation(db: DatabaseSync, scope: string, thread: Thread, today: string,
  system: string, question: string, matches: { hits: Hit[]; offline: boolean }): Plan {
  const { budget, after, enabled, digest } = thread
  const limit = budget - Math.min(1536, Math.floor(budget / 5))
  const hits = [...matches.hits].sort((a, b) => b.score - a.score)
  let current = currentMessage(question, hits, [])
  while (hits.length && tokens(system) + tokens(current) > limit - 256) {
    hits.pop()
    current = currentMessage(question, hits, [])
  }
  const available = limit - tokens(system) - tokens(current)
  if (available < 0) throw new InputError('消息超过上下文预算，请缩短内容或在小本子里调大预算。')
  const reserve = enabled ? Math.min(1200, Math.floor(available * 0.22)) : 0
  const rows = db.prepare('SELECT id, day, question, answer FROM chat_turns WHERE scope=? AND id>? ORDER BY id DESC LIMIT 32')
    .all(scope, after)
  const recent: ModelRequest['messages'] = []
  let used = 0, before = Number.MAX_SAFE_INTEGER
  for (const row of rows) {
    const q = (row.day && row.day !== today ? '〔' + row.day + '〕' : '') + String(row.question)
    const a = String(row.answer)
    const cost = tokens(q) + tokens(a)
    if (used + cost > available - reserve) break
    recent.unshift({ role: 'user', content: q }, { role: 'assistant', content: a })
    used += cost
    before = Number(row.id)
  }
  const selected: Digest['items'] = []
  if (enabled) {
    fold(db, scope, digest, after, before)
    // Keep the newest continuation, then decisions, then other excerpts.
    // A shorter question or a larger budget can bring summarized turns
    // back into the verbatim window. Never present both copies.
    const newest = digest.items.filter(item => item.id < before).reverse()
    const candidates = [...newest.slice(0, 1), ...newest.slice(1).sort((a, b) => +b.important - +a.important)]
    for (const item of candidates) {
      const excerpt = [...selected, item].sort((a, b) => a.id - b.id).map(i => i.text)
      const updated = currentMessage(question, hits, excerpt)
      if (tokens(system) + tokens(updated) + used > limit) continue
      current = updated
      selected.push(item)
    }
  }
  return {
    messages: [{ role: 'system', content: system }, ...recent, { role: 'user', content: current }],
    digest,
    report: {
      turns: recent.length / 2, tokens: tokens(system) + tokens(current) + used,
      summary: selected.length > 0, offline: matches.offline,
      recalled: hits.map(({ note, reason }) => ({ id: note.id, reason }))
    }
  }
}
