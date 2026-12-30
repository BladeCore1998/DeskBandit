import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { ModelError, type ModelRequest } from '../../agent/completion.mts'
import type { Connection, Turn, Progress } from '../../shared/chat.mts'
import { providerFor } from '../../shared/providers.mts'
import { bandit, type PetAction } from '../../shared/bandit.mts'
import type { BookChange } from '../../shared/companion.mts'
import type { Line, Speech } from '../../shared/speech.mts'
import { Companion, requestedNote } from './companion.mts'
import { localDay } from './bond.mts'
import { InputError } from './input-error.mts'
import { decodeReply, excerpt } from './reply.mts'
import { RoomHistory } from '../room-history.mts'

type Generate = (request: ModelRequest, emit: (delta: string) => void, signal: AbortSignal) => Promise<void>
const interactions: Record<PetAction, string> = {
  pet: '用户摸了摸你的头', feed: '用户喂了你一块干脆面', sleep: '用户让你打盹', wake: '用户叫醒了你',
  dance: '用户让你跳了摆爪舞'
}

export class Chat {
  private db: DatabaseSync
  readonly rooms: RoomHistory
  private companion: Companion
  private generate: Generate
  private connection?: Connection
  private scope = ''
  private active?: AbortController
  private latest?: { action: PetAction; time: number }
  private followUp?: { id: number; until: number }
  private notify: (progress: Progress, speech?: Speech) => void
  progress: Progress = { activity: 'idle' }

  constructor(path: string, generate: Generate, notify: (progress: Progress, speech?: Speech) => void = () => {}) {
    this.generate = generate
    this.notify = notify
    this.db = new DatabaseSync(path)
    this.rooms = new RoomHistory(this.db)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chat_turns (
        id INTEGER PRIMARY KEY, scope TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, day TEXT
      );
      CREATE INDEX IF NOT EXISTS chat_scope ON chat_turns(scope, id);
      CREATE TABLE IF NOT EXISTS go_sessions (scope TEXT PRIMARY KEY, session_id TEXT NOT NULL);
    `)
    if (!this.db.prepare('PRAGMA table_info(chat_turns)').all().some(column => column.name === 'day')) {
      this.db.exec('ALTER TABLE chat_turns ADD COLUMN day TEXT')
    }
    this.companion = new Companion(this.db)
  }

  private transaction<T>(write: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = write()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  configure(connection: Connection) {
    this.cancel()
    this.companion.dismiss()
    this.latest = undefined
    this.followUp = undefined
    this.connection = connection
    this.scope = JSON.stringify([connection.baseURL, connection.model])
    if (this.progress.activity !== 'idle' || this.progress.retry) this.publish({ activity: 'idle' })
  }

  observe(action: PetAction, time = Date.now()) {
    if (this.connection?.sharePet) {
      this.latest = { action, time }
      this.companion.interact(this.scope, action)
    }
  }

  notebook() {
    return this.companion.view(this.scope, this.connection?.sharePet)
  }

  checkIn() {
    if (!this.active && this.scope && this.progress.activity === 'idle') {
      const greeting = this.companion.checkIn(this.scope, localDay())
      if (greeting) this.followUp = { id: greeting.id, until: Date.now() + 600000 }
      return greeting?.text
    }
  }

  change(action: BookChange) {
    if (this.active) throw new InputError(`请等${bandit.nameZh}回复结束再修改小本子。`)
    const reset = this.transaction(() => this.companion.change(this.scope, action))
    if (reset) {
      this.latest = undefined
      this.followUp = undefined
      this.publish({ activity: 'idle' })
    }
  }

  history(limit = 50, after = 0): Turn[] {
    return this.db.prepare(
      'SELECT question, answer FROM chat_turns WHERE scope = ? AND id > ? ORDER BY id DESC LIMIT ?'
    ).all(this.scope, after, limit).reverse().map(row => ({
      question: String(row.question), answer: String(row.answer)
    }))
  }

  // Workers are short-lived. Go needs the same opaque ID on every turn, even after a restart.
  private goSession() {
    const row = this.db.prepare('SELECT session_id FROM go_sessions WHERE scope = ?').get(this.scope)
    if (row) return String(row.session_id)
    const id = 'ses_' + randomUUID()
    this.db.prepare('INSERT INTO go_sessions VALUES (?, ?)').run(this.scope, id)
    return id
  }

  async send(value: string) {
    if (this.active) throw new InputError(`${bandit.nameZh}正在回复。`)
    if (!this.connection) throw new InputError('请先设置模型。')
    const question = value.trim()
    if (!question || question.length > 4000) throw new InputError('请输入 1 到 4000 个字符。')
    const draft = requestedNote(question)
    this.companion.dismiss()
    if (draft) {
      this.publish({ activity: 'idle' })
      return draft
    }
    if (this.latest && Date.now() - this.latest.time >= 120000) this.latest = undefined
    const interaction = this.latest ? `最近两分钟内，${interactions[this.latest.action]}。只在相关时自然提及。` : ''
    const checkInId = this.followUp && Date.now() < this.followUp.until ? this.followUp.id : undefined
    const plan = this.companion.context(this.scope, question, interaction, this.connection.sharePet, checkInId)
    const { messages } = plan
    const request = new AbortController()
    this.active = request
    this.publish({ activity: 'thinking', turn: { question, answer: '' } })
    let raw = ''
    let scheduled: ReturnType<typeof setTimeout> | undefined
    function answerOf(lines: Line[]) {
      return lines.map(line => line.text).join('\n')
    }
    const stream = () => {
      scheduled = undefined
      if (this.active !== request) return
      const lines = decodeReply(raw, false)
      const answer = answerOf(lines)
      if (answer.trim() && answer !== this.progress.turn?.answer) {
        this.publish({ activity: 'replying', turn: { question, answer } }, excerpt(lines))
      }
    }
    try {
      const sessionId = providerFor(this.connection.baseURL) === 'OpenCode Go' ? this.goSession() : undefined
      await this.generate({ ...this.connection, messages, sessionId }, delta => {
        if (this.active !== request) return
        raw += delta
        // Coalesce token bursts before parsing and updating either window.
        if (!this.progress.turn?.answer && raw.length < 96) stream()
        else scheduled ??= setTimeout(stream, 40)
      }, request.signal)
      if (this.active !== request) return
      let proposed: unknown
      const lines = decodeReply(raw, true, draft => { proposed = draft })
      const answer = answerOf(lines)
      if (!answer.trim()) throw new ModelError('没有收到文字回复，请重试。')
      this.transaction(() => {
        this.db.prepare('INSERT INTO chat_turns (scope, question, answer, day) VALUES (?, ?, ?, ?)')
          .run(this.scope, question, answer, localDay())
        this.companion.complete(this.scope, question, plan, proposed)
      })
      this.active = undefined
      this.followUp = undefined
      this.publish({ activity: 'done' }, excerpt(lines))
    } catch (error) {
      if (this.active !== request) return
      this.companion.dismiss()
      this.active = undefined
      this.publish({
        activity: 'error', retry: question,
        error: error instanceof ModelError ? error.message : '回复未能保存，请检查本地存储或重试。'
      })
    } finally {
      clearTimeout(scheduled)
    }
  }

  private publish(progress: Progress, speech?: Speech) {
    this.progress = progress
    this.notify(progress, speech)
  }

  cancel() {
    if (!this.active) return
    const request = this.active
    this.active = undefined
    request.abort()
    this.publish({ activity: 'idle', retry: this.progress.turn?.question })
  }

  clear() {
    this.cancel()
    this.latest = undefined
    this.followUp = undefined
    this.transaction(() => {
      this.db.prepare('DELETE FROM chat_turns WHERE scope = ?').run(this.scope)
      this.companion.resetHistory(this.scope)
    })
    this.publish({ activity: 'idle' })
  }

  close() {
    this.cancel()
    this.db.close()
  }
}
