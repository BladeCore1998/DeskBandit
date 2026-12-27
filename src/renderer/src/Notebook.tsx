import { useEffect, useState } from 'react'
import { bandit } from '../../shared/bandit.mts'
import { kinds, voices, type BookChange, type NoteDraft, type Notebook, type Voice } from '../../shared/companion.mts'
import type { Settings } from '../../shared/chat.mts'
import portrait from '../../../resources/deskbandit.png'
import { Together, ContextPanel } from './NotebookInsights'
import './notebook.css'

type Change = (action: BookChange) => Promise<boolean>
interface Props {
  book: Notebook
  settings?: Settings
  initial?: NoteDraft
  onReview(waiting: boolean): void
  change: Change
  close(): void
  busy: boolean
  error: string
}

export function Suggestion({ draft, review, dismiss }: {
  draft: NoteDraft; review(): void; dismiss(): void
}) {
  return <aside className="suggestion">
    <div><strong>{draft.id ? '要把后续补进这段经历吗？' : `要我记下这${draft.kind === 'event' ? '段' : '个'}${kinds[draft.kind]}吗？`}</strong>
      <span>{draft.id ? draft.text.split('\n').at(-1) : draft.text}</span></div>
    <button onClick={dismiss}>跳过</button>
    <button aria-label="查看建议" onClick={review}>看看</button>
  </aside>
}

function VoicePicker({ book, change, busy }: Pick<Props, 'book' | 'change' | 'busy'>) {
  return <section className="voice-picker">
    <h1>你喜欢我怎么说话？</h1>
    <p>聊天和桌宠台词都会变，换模型也保留。</p>
    {(Object.keys(voices) as Voice[]).map(key => {
      const item = voices[key]
      return <button key={key} className="voice-choice" aria-pressed={book.voice === key}
        aria-label={item.label} disabled={busy} onClick={() => void change({ type: 'voice', voice: key })}>
        <span><strong>{item.label}</strong><small>{item.example}</small></span>
        <i aria-hidden="true"/>
      </button>
    })}
    <p>遇到正事，我会帮你理清问题。你难过时，我先听你说。</p>
  </section>
}

function PetMemories({ book }: Pick<Props, 'book'>) {
  return <details className="pet-memories" open={!book.notes.length}>
    <summary>
      <img src={portrait} alt="" width="32" height="32"/>
      <strong>{bandit.nameZh}的内置记忆</strong>
      <small>随性格更新</small>
    </summary>
    <dl>
      {Object.entries(book.builtIn).map(([label, text]) =>
        <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}
    </dl>
  </details>
}

function Editor({ book, draft, change, cancel, busy, error, saved }: {
  book: Notebook; draft: NoteDraft; change: Change; cancel(): void; busy: boolean; error: string; saved(): void
}) {
  const [kind, setKind] = useState(draft.kind)
  const [text, setText] = useState(draft.text)
  const [keyword, setKeyword] = useState(draft.keyword ?? '')
  const [date, setDate] = useState(draft.date ?? book.bond.week.at(-1)!.date)
  const [checkIn, setCheckIn] = useState(draft.checkIn ?? false)
  const keyed = kind === 'topic' || kind === 'event'
  const existing = kind === 'name' ? book.notes.find(n => n.kind === 'name' && n.id !== draft.id) : undefined
  const limit = kind === 'name' ? 20 : 100
  const invalid = !text.trim() || text.length > limit || (keyed && !keyword.trim()) || (kind === 'event' && !date)
  return <form className="book-editor" onSubmit={async e => {
    e.preventDefault()
    if (busy || invalid || (existing && draft.id)) return
    const note = { id: draft.id ?? existing?.id, kind, text, keyword, date, checkIn }
    if (await change({ type: 'save', note })) saved()
  }}>
    <h1>{draft.id ? '修改记忆' : '要记下这一条吗？'}</h1>
    <p>仅存于当前连接，请别写密码或其他敏感信息。</p>
    <div className="book-tabs">
      {(Object.keys(kinds) as Array<NoteDraft['kind']>).map(k =>
        <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{kinds[k]}</button>)}
    </div>
    {keyed && <div className="event-fields">
      <label>{kind === 'event' ? '这件事的简称' : '话题关键词'}
        <input value={keyword} name="keyword" maxLength={30} onChange={e => setKeyword(e.target.value)}
          placeholder={kind === 'event' ? '例如 面试' : '例如 DeskBandit'}/>
      </label>
      {kind === 'event' && <label>发生或计划日期
        <input name="eventDate" type="date" value={date} onChange={e => setDate(e.target.value)} required/>
      </label>}
    </div>}
    <label>{kind === 'name' ? '以后怎么称呼你？' : '记忆内容'}
      <textarea name="noteText" autoFocus rows={kind === 'name' ? 1 : kind === 'event' ? 2 : 3} value={text} maxLength={limit}
        onChange={e => setText(e.target.value)} placeholder={kind === 'name' ? '阿星' : kind === 'topic' ? '项目的主色是奶油黄' : '我喜欢先看结论，再看细节'}/>
    </label>
    <div className="book-hint"><small>{!book.enabled ? '记忆已暂停，重新开启后才会使用。' :
      keyed ? '聊到相关内容时才会附给模型。' : '启用时优先附给模型。'}</small>
      <small>{text.length}/{limit}</small></div>
    {kind === 'event' && book.notes.some(n => n.id === draft.id && n.asked && n.date === date) ?
      <p>已经问候过这件事了，保存后不会再问。</p> : kind === 'event' && <label className="choice check-in">
      <input type="checkbox" name="checkIn" checked={checkIn} onChange={e => setCheckIn(e.target.checked)}/>
      <span>过后在桌面问我一次<small>日期过后的 14 天内，启动时气泡会显示简称。每天最多一次，无需联网。</small></span>
    </label>}
    {existing && <p>{draft.id ? '已有称呼，请直接编辑那条记忆。' : `保存后将替换原称呼「${existing.text}」。`}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="book-actions">
      <button type="button" disabled={busy} onClick={cancel}>取消</button>
      <button className="primary" aria-label="确认记住" disabled={busy || invalid || !!(existing && draft.id)}>确认记住</button>
    </div>
  </form>
}

const pages = { notes: '记忆', together: '相伴', context: '上下文', voice: '性格' }
export function NotebookPanel({ book, initial, settings, change, close, busy, error, onReview }: Props) {
  const [tab, setTab] = useState<keyof typeof pages>('notes')
  const [editing, setEditing] = useState(initial)
  const [filter, setFilter] = useState('')
  const [remove, setRemove] = useState<number | 'all' | 'fresh' | 'resetBond'>()
  const finish = () => initial ? close() : setEditing(undefined)
  useEffect(() => { onReview(!!editing || remove !== undefined) }, [editing, remove, onReview])

  if (editing) return <div className="notebook" key="editor">
    <Editor book={book} draft={editing} change={change} cancel={finish} saved={finish} busy={busy} error={error}/>
  </div>

  const shown = book.notes.filter(n => [n.text, n.keyword, n.date, kinds[n.kind]].join(' ').toLowerCase().includes(filter.toLowerCase().trim()))
  const warning = remove === 'all' ? '清空全部个人记忆、摘要和相伴记录？' :
    remove === 'fresh' ? '撤下摘要和近期心情，从下一条重新积累上下文？历史和记忆保留。' :
    remove === 'resetBond' ? '清除天数、互动和心情，并重新积累上下文？' :
    '忘记「' + book.notes.find(n => n.id === remove)?.text.slice(0, 10) + '」？'
  return <div className="notebook" key={tab}>
    <div className="book-tabs">
      {(Object.keys(pages) as (keyof typeof pages)[]).map(key =>
        (settings || key === 'notes' || key === 'voice') && <button key={key} aria-label={pages[key]}
          aria-pressed={tab === key} onClick={() => { setTab(key); setRemove(undefined) }}>{pages[key]}</button>)}
    </div>
    {error && <p role="alert">{error}</p>}
    {remove !== undefined && <div className="clear-prompt">
      <span>{warning}</span>
      <button disabled={busy} onClick={() => setRemove(undefined)}>取消</button>
      <button aria-label={remove === 'fresh' || remove === 'resetBond' ? '确认重置' : '确认忘记'} disabled={busy} onClick={async () => {
        const action: BookChange = typeof remove === 'number' ? { type: 'forget', id: remove } :
          { type: remove === 'all' ? 'erase' : remove }
        if (await change(action)) { setRemove(undefined); setFilter('') }
      }}>确认</button>
    </div>}
    {tab === 'notes' && <PetMemories book={book}/>}
    {tab === 'voice' ? <VoicePicker book={book} change={change} busy={busy}/> :
      tab === 'context' ? <ContextPanel book={book} change={change} busy={busy} reset={() => setRemove('fresh')}/> :
      tab === 'together' ? <Together book={book} change={change} busy={busy} reset={() => setRemove('resetBond')}
        edit={note => { setRemove(undefined); setEditing(note) }}/> :
      !settings ? <div className="empty-book">
        <strong>我该怎么称呼你呀？</strong>
        <p>在聊天设置里选好模型后，试着告诉我<br/>「以后叫我阿星吧」。等你确认，我就记下。</p>
      </div> :
      <>
        <div className="book-heading">
          <label><input type="checkbox" checked={book.enabled} disabled={busy}
            onChange={e => void change({ type: 'enabled', value: e.target.checked })}/>使用长期记忆</label>
          <label><input type="checkbox" checked={book.suggest} disabled={!book.enabled || busy}
            onChange={e => void change({ type: 'suggest', value: e.target.checked })}/>主动建议</label>
        </div>
        <p>{book.enabled ? '称呼和偏好优先使用。话题和经历按语义、关键词和日期选取。建议要等你确认才保存。' : '记忆、相伴和摘要已暂停。仍保留聊天记录，使用近期对话。'}</p>
        <p>修改、忘记或暂停记忆后，旧对话只供翻看。</p>
        <div className="book-row">
          <strong>关于你 · {book.notes.length} 条记忆</strong>
          <button className="add-note" disabled={busy} onClick={() => { setFilter(''); setRemove(undefined); setEditing({ kind: 'preference', text: '' }) }}>＋ 添加</button>
        </div>
        {book.notes.length > 3 && <input type="search" className="note-search" aria-label="搜索记忆"
          placeholder="搜索内容、关键词或日期" value={filter} onChange={e => setFilter(e.target.value)}/>}
        {!!book.notes.length && !shown.length && <p>没有找到相关记忆。</p>}
        {!book.notes.length && <div className="empty-book">
          <strong>还没写下第一条。</strong>
          <p>试着在聊天里说「记住，我叫阿星」。<br/>等你确认，我才会写在这里。</p>
        </div>}
        {shown.map(note => <article key={note.id} className="note">
          <div className="book-row">
            <strong>{kinds[note.kind]}{note.keyword && ' · ' + note.keyword}</strong>
            <button disabled={busy} onClick={() => { setRemove(undefined); setEditing(note) }}>编辑</button>
            <button disabled={busy} onClick={() => setRemove(note.id)}>忘记</button>
          </div>
          {note.date && <small>{note.date}{note.checkIn && (note.asked ? ' · 已问候' : ' · 已允许桌面问候')}</small>}
          <div>{note.text}</div>
        </article>)}
        {!!book.notes.length && <button className="erase-notes" aria-label="清空记忆" disabled={busy} onClick={() => setRemove('all')}>清空记忆</button>}
      </>}
  </div>
}
