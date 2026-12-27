import { budgets, type BookChange, type Notebook, type NoteDraft } from '../../shared/companion.mts'
import { Bandit } from './Bandit'
import { Charm } from './Charm'

interface Props {
  book: Notebook
  busy: boolean
  change(action: BookChange): Promise<boolean>
  reset(): void
}

export function Together({ book, busy, change, reset, edit }: Props & { edit(note: NoteDraft): void }) {
  const { bond, enabled, growth } = book
  const events = book.notes.filter(n => n.kind === 'event').sort((a, b) => b.date!.localeCompare(a.date!))
  const peak = Math.max(1, ...bond.week.map(d => d.turns))
  const today = bond.week.at(-1)!.date
  const moods = bond.week.filter(d => d.mood)
  return <section className="together">
    <div className="bond-card">
      <div>
        <small>{bond.since ? '从 ' + bond.since + ' 开始' : '从第一句你好开始'}</small>
        <h1>{bond.stage}</h1>
        <span>聊过 <b>{bond.days}</b> 天，<b>{bond.turns}</b> 轮对话</span>
      </div>
      <Bandit pose={bond.days >= 2 ? 'hug' : 'greet'} size={210} still/>
    </div>
    <div className="book-row">
      <strong>这一周</strong>
      <label className="growth-option"><input type="checkbox" checked={enabled && growth}
        disabled={busy || !enabled} onChange={e => void change({ type: 'growth', value: e.target.checked })}/>记录相伴</label>
    </div>
    <div className="week">
      {bond.week.map(day => <div key={day.date} title={day.date + ' · ' + day.turns + ' 轮'}>
        <small>{day.turns || '·'}</small>
        <i style={{ height: 4 + 24 * day.turns / peak }} data-active={day.turns > 0}/>
        <small>{day.date === today ? '今天' : day.date.slice(-2) + '日'}</small>
      </div>)}
    </div>
    {!!moods.length && <div className="moods">{moods.map(d => <span key={d.date}>
      {d.date === today ? '今天' : d.date.slice(5)} · {d.mood}</span>)}</div>}
    {bond.habit && <p>我们最常一起做的事是{bond.habit}。</p>}
    <p>{enabled && growth ? '聊天时附上相伴统计和最近两天你提到的心情。开启互动分享后，还会统计常见动作。' :
      '已暂停相伴记录。之前的统计仍可查看。'}</p>
    <div className="book-row"><strong>共同经历 · {events.length}</strong>
      <button className="add-note" aria-label="添加经历" disabled={busy}
        onClick={() => edit({ kind: 'event', text: '', date: today })}>＋ 记一件事</button>
    </div>
    {!events.length && <p>试试告诉我「明天我要去面试」。确认日期后，还能约好让我过后问问你。</p>}
    {events.map(note => <button key={note.id} className="memory-event" disabled={busy} onClick={() => edit(note)}>
      <Charm name={note.date! > today ? 'wake' : 'chat'}/>
      <span><small>{note.date} · {note.keyword}{note.checkIn && (note.asked ? ' · 已问候' : ' · 允许问候')}</small>
        {note.text}</span><i aria-hidden="true">›</i>
    </button>)}
    <button className="erase-notes" disabled={busy} onClick={reset}>重置相伴记录</button>
  </section>
}

export function ContextPanel({ book, busy, change, reset }: Props) {
  const { report, budget, summary, summarized } = book
  return <section className="context-info">
    <div className="context-card">
      <div className="book-row"><strong>上次回复参考了什么？</strong><Charm name="book"/></div>
      {report ? <>
        <div className="context-counts">
          <span><b>{report.turns}</b> 轮原文</span>
          <span><b>{report.recalled.length}</b> 条记忆</span>
          <span>{report.summary ? '含摘要' : '未用摘要'}</span>
        </div>
        <div className="usage"><i style={{ width: (100 * report.tokens / budget) + '%' }}/></div>
        <small>输入约 {report.tokens.toLocaleString()} / {budget.toLocaleString()} tokens</small>
        {report.recalled.map(hit => <div className="recall-item" key={hit.id}>
          <small>{hit.reason}</small><span>{book.notes.find(n => n.id === hit.id)?.text}</span>
        </div>)}
        {!report.offline && <p>本地向量文件不可用，已改用关键词和日期匹配。</p>}
      </> : <p>聊完一轮后，这里会显示选中的记忆和估算用量。</p>}
    </div>
    <div className="book-row"><strong>上下文预算</strong><small>按模型容量选择</small></div>
    <div className="book-tabs budget">{budgets.map(value => <button key={value} aria-pressed={value === budget}
      disabled={busy} onClick={() => void change({ type: 'budget', value })}>{value / 1024}K</button>)}</div>
    <p>为回复预留空间，优先保留最近的完整问答，最多 32 轮。实际用量因模型而异。</p>
    <details className="summary">
      <summary>较早对话摘要 <small>{summarized ? '已整理 ' + summarized + ' 轮' : '暂无'}</small></summary>
      <p>{!book.enabled ? '长期记忆已暂停。' : '原文放不下时，在本机摘取决定、进度和近期重点。保留最多 10 则，不额外请求模型。'}</p>
      {summary.map((text, i) => <p className="excerpt" key={i}>{text}</p>)}
    </details>
    <button type="button" className="erase-notes" disabled={busy} onClick={reset}>重新开始上下文</button>
  </section>
}
