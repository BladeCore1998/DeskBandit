import { useEffect, useRef, useState } from 'react'
import { bandit } from '../../shared/bandit.mts'
import type { ChatBridge, ChatView, Settings, SettingsInput, Turn } from '../../shared/chat.mts'
import { connectionBase, effortLabels, effortOptions, modelId, providerFor } from '../../shared/providers.mts'
import portrait from '../../../resources/deskbandit.png'
import { Bandit } from './Bandit'
import { MotionAlbum } from './MotionAlbum'
import { voices, type BookChange, type NoteDraft } from '../../shared/companion.mts'
import { NotebookPanel, Suggestion } from './Notebook'
import { format } from './lines.mts'
import './chat.css'

const albumTitle = `${bandit.nameZh}的动作簿`
const bookTitle = `${bandit.nameZh}的小本子`

const icons = {
  paw: 'M6 15c1-2 3-5 6-5s5 3 6 5c2 4 0 6-3 5l-3-1-3 1c-3 1-5-1-3-5ZM4 7a1.7 2.3 0 1 0 .01 0ZM9 3a1.7 2.3 0 1 0 .01 0ZM15 3a1.7 2.3 0 1 0 .01 0ZM20 7a1.7 2.3 0 1 0 .01 0Z',
  book: 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 16a2 2 0 0 1 2-2h13M9 3v8l3-2 3 2V3',
  close: 'M6 6l12 12M6 18L18 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  settings: 'M4 7h5m4 0h7M4 17h10m4 0h2M13 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  clear: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  send: 'M12 20V4m-7 7 7-7 7 7',
  replay: 'M4 11a8 8 0 1 1 2 6M4 5v6h6m1-2 5 3-5 3Z',
  stop: 'M6 6h12v12H6z'
}
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill={name === 'stop' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]}/>
  </svg>
}

function Setup({ settings, save, busy, error }: {
  settings?: Settings; save(input: SettingsInput): void; busy: boolean; error: string
}) {
  const [baseURL, setURL] = useState(settings?.baseURL ?? '')
  const [model, setModel] = useState(settings?.model ?? '')
  const initial = settings?.reasoningEffort
  const [mode, setMode] = useState(initial === 'none' ? 'off' : initial ? 'on' : 'auto')
  const [effort, setEffort] = useState<string>(initial ?? '')
  const [forget, setForget] = useState(false)
  const secret = useRef<HTMLInputElement>(null)
  const address = connectionBase(baseURL)
  const provider = address && providerFor(address)
  const resolved = modelId(address ?? '', model)
  const levels = effortOptions(address ?? '', resolved)
  const selected = levels.find(level => level === effort) ?? (levels.includes('medium') ? 'medium' : 'high')
  const keep = settings?.hasKey && address === settings.baseURL

  function changeAddress(value: string) {
    if (connectionBase(value) !== address) {
      if (secret.current) secret.current.value = ''
      setForget(false)
    }
    setURL(value)
  }
  return (
    <form className="setup" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const key = String(data.get('key') || '').trim()
      save({
        baseURL, model: String(data.get('model')), sharePet: data.has('sharePet'),
        reasoningEffort: mode === 'auto' ? undefined : mode === 'off' ? 'none' : selected,
        key: !key && keep && !forget ? undefined : key
      })
    }}>
      <h1>连接聊天模型</h1>
      <p>填入基础地址或完整的 Chat Completions 地址。</p>
      <label>服务地址 {provider && <small>{provider}</small>}
        <input name="baseURL" inputMode="url" autoComplete="off" spellCheck={false} value={baseURL} required maxLength={2048}
          placeholder="https://example.com/v1" onChange={e => changeAddress(e.target.value)} />
      </label>
      <label>模型名称
        {resolved && resolved !== model.trim() && <small> 将使用 {resolved}</small>}
        <input name="model" required maxLength={160} defaultValue={settings?.model} onChange={e => setModel(e.target.value)}
          placeholder="填写服务提供的模型 ID" spellCheck={false} />
      </label>
      <label>API 密钥 <small>{keep ? '已保存' : provider ? '必填' : '按需填写'}</small>
        <input ref={secret} name="key" type="password" autoComplete="new-password" maxLength={4096}
          required={!!provider && !keep} disabled={forget && !!keep}
          placeholder={keep ? '留空保留已保存的密钥' : provider ? `填写 ${provider} 的密钥` : '本机免密服务可留空'} />
      </label>
      {keep && <label className="choice"><input type="checkbox" checked={forget}
        onChange={e => setForget(e.target.checked)}/>移除已保存的密钥</label>}
      <div className="reasoning">
        <label>推理模式
          <select name="reasoning" value={mode} onChange={e => setMode(e.target.value)}>
            <option value="auto">跟随模型</option>
            <option value="on">开启</option>
            <option value="off">关闭</option>
          </select>
        </label>
        <label>推理强度
          <select name="reasoningEffort" disabled={mode !== 'on'} value={mode === 'on' ? selected : ''}
            onChange={e => setEffort(e.target.value)}>
            {mode !== 'on' && <option value="">{mode === 'off' ? '已关闭' : '跟随模型'}</option>}
            {levels.map(level => <option key={level} value={level}>{effortLabels[level]} · {level}</option>)}
          </select>
        </label>
      </div>
      <label className="choice">
        <input type="checkbox" name="sharePet" defaultChecked={settings?.sharePet}/>
        <span>让{bandit.nameZh}记得刚才的互动<small>附上两分钟内最后一次互动。记录相伴时也会统计常见动作。</small></span>
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? '保存中…' : '保存并聊天'}</button>
    </form>
  )
}

function Exchange({ turn }: { turn: Turn }) {
  return <>
    <div className="question">{turn.question}</div>
    <div className="answer">{!turn.answer ? '让我想想…' : format(turn.answer).map(({ text, style }, i) => {
      if (style === 'bold') return <strong key={i}>{text}</strong>
      if (style === 'code') return <code key={i}>{text}</code>
      if (style === 'block') return <pre key={i}>{text}</pre>
      return text
    })}</div>
  </>
}

export function ChatPanel({ chat }: { chat: ChatBridge }) {
  const [album, setAlbum] = useState(chat.initialPage === 'album')
  const [reviewing, setReviewing] = useState(false)
  const [view, setView] = useState<ChatView>()
  const [editing, setEditing] = useState(false)
  const [book, setBook] = useState<{ draft?: NoteDraft } | undefined>(() => chat.initialPage === 'book' ? {} : undefined)
  const [savedNote, setSavedNote] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const settings = view?.settings
  const setup = editing || !settings
  const pending = view?.progress.turn
  const turns = view?.turns ?? []
  const suggestion = view?.notebook.suggestion
  const waiting = !album && (book ? reviewing : !setup && (confirm || !!suggestion && !pending && !busy))

  useEffect(() => chat.onPage(page => {
    setAlbum(page === 'album')
    if (page === 'book') {
      setConfirm(false)
      setBook(current => current ?? {})
    }
    if (page === 'chat' && !reviewing) setBook(undefined)
  }), [chat, reviewing])
  useEffect(() => {
    chat.setConfirming(waiting)
  }, [chat, waiting])
  useEffect(() => {
    if (!album) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAlbum(false) }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [album])

  function report(reason: unknown) {
    const text = reason instanceof Error ? reason.message : ''
    setError(text.split('Error: ').at(-1) || '操作失败，请重试。')
  }
  useEffect(() => {
    void chat.read().then(data => {
      setView(data)
      setDraft(data.progress.retry ?? '')
    }).catch(report)
    return chat.onProgress(progress => {
      if (progress.activity === 'done') {
        void chat.read().then(setView).catch(report)
      } else {
        setView(prev => prev && { ...prev, progress })
        if (progress.retry) setDraft(progress.retry)
      }
    })
  }, [chat])

  useEffect(() => {
    if (!album && !setup && !pending && !confirm && !book) box.current?.focus()
  }, [album, setup, !!pending, confirm, book])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [view, setup, book])
  useEffect(() => {
    if (!savedNote) return
    const timer = window.setTimeout(() => setSavedNote(false), 2800)
    return () => window.clearTimeout(timer)
  }, [savedNote])

  function showBook(draft?: NoteDraft) {
    setReviewing(!!draft)
    setSavedNote(false)
    setError('')
    setConfirm(false)
    setBook({ draft })
  }
  function back() {
    if (!book) setEditing(false)
    setReviewing(false)
    setError('')
    setBook(undefined)
  }
  async function change(action: BookChange) {
    setBusy(true)
    setError('')
    try {
      setView(await chat.change(action))
      if (action.type === 'save' && book?.draft) setSavedNote(true)
      return true
    } catch (err) {
      report(err)
      return false
    } finally { setBusy(false) }
  }

  async function save(input: SettingsInput) {
    setBusy(true)
    setError('')
    try {
      const next = await chat.save(input)
      if (settings?.baseURL !== next.settings?.baseURL || settings?.model !== next.settings?.model) setDraft('')
      setView(next)
      setEditing(false)
    } catch (err) { report(err) } finally { setBusy(false) }
  }
  async function send() {
    if (!draft.trim() || pending || busy) return
    setSavedNote(false)
    setBusy(true)
    setError('')
    setDraft('')
    try {
      const note = await chat.send(draft)
      if (note) {
        setView(await chat.read())
        showBook(note)
      }
    }
    catch (err) { setDraft(draft); report(err) }
    finally { setBusy(false) }
  }
  async function clear() {
    try {
      setView(await chat.clear())
      setDraft('')
      setError('')
      setConfirm(false)
    } catch (err) { report(err) }
  }

  const issue = error || view?.notice || ''
  return <>
    {album && <main className="chat-shell">
      <header>
        <button title="返回对话" aria-label="返回对话" onClick={() => setAlbum(false)}><Icon name="back"/></button>
        <div className="chat-title"><strong>{albumTitle}</strong></div>
        <button aria-label="关闭" title="关闭" onClick={() => window.close()}><Icon name="close"/></button>
      </header>
      <MotionAlbum chat={chat}/>
    </main>}
    <main className="chat-shell" hidden={album}>
      <header>
        {editing || book ? <button title="返回对话" aria-label="返回对话" disabled={busy}
          onClick={back}><Icon name="back"/></button>
          : <img src={portrait} alt="" width="38" height="38"/>}
        <div className="chat-title">
          <strong>{book ? bookTitle : editing ? '聊天设置' : bandit.nameZh}</strong>
          {settings && !editing && <small title={settings.baseURL}>{settings.model} · {new URL(settings.baseURL).host}</small>}
        </div>
        {!editing && !book && <button aria-label={albumTitle} title={albumTitle}
          onClick={() => setAlbum(true)}><Icon name="paw"/></button>}
        {view && !editing && !book && <button aria-label={bookTitle} title={bookTitle} disabled={busy || !!pending}
          onClick={() => showBook()}><Icon name="book"/></button>}
        {!setup && !book && <>
          {turns.length > 0 && <button aria-label="清空对话" title="清空对话" disabled={!!pending}
            onClick={() => setConfirm(!confirm)}><Icon name="clear"/></button>}
          <button aria-label="聊天设置" title="聊天设置" disabled={!!pending}
            onClick={() => { setEditing(true); setConfirm(false); setError('') }}><Icon name="settings"/></button>
        </>}
        <button aria-label="关闭" title="关闭" onClick={() => window.close()}><Icon name="close"/></button>
      </header>
      {view && setup && <div className="setup-container" hidden={!!book}>
        <Setup settings={settings} save={save} busy={busy} error={issue}/>
      </div>}
      {!view ? <p role="status">{issue || '正在打开…'}</p> : book ?
        <NotebookPanel book={view.notebook} initial={book.draft} settings={settings}
          change={change} close={back} busy={busy || !!pending} error={error} onReview={setReviewing}/> : setup ? null :
        <>
          {confirm && <div className="clear-prompt">
            清空对话和摘要，保留记忆和相伴统计？
            <button onClick={() => setConfirm(false)}>取消</button>
            <button onClick={clear}>清空</button>
          </div>}
          <div className="chat-log" ref={log} role="log">
            {!turns.length && !pending && (
              <div className="welcome">
                <Bandit pose={draft.trim() ? 'rub' : 'greet'} size={288} still={album}/>
                <h1>{voices[view.notebook.voice].welcome}</h1>
                <p>今天想和我聊点什么？</p>
              </div>
            )}
            {turns.map((turn, index) => <Exchange turn={turn} key={index}/>)}
            {pending && <Exchange turn={pending}/>}
            {view.progress.activity === 'done' && !waiting && <button className="replay" aria-label="再演一次"
              title="让桌面上的小迪再演一次这条回复" onClick={() => void chat.replay().catch(report)}>
              <Icon name="replay"/>再演一次
            </button>}
          </div>
          {suggestion && !pending && !busy && !confirm &&
            <Suggestion draft={suggestion} review={() => showBook(suggestion)} dismiss={() => void change({ type: 'dismiss' })}/>}
          {(issue || view.progress.error) && <p role="alert">{issue || view.progress.error}</p>}
          <form className="composer" onSubmit={event => { event.preventDefault(); void send() }}>
            <textarea ref={box} name="question" aria-label="消息" rows={2} placeholder={`和${bandit.nameZh}说点什么…`}
              value={draft} maxLength={4000} disabled={!!pending || confirm} onChange={e => setDraft(e.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                  event.preventDefault()
                  void send()
                }
              }}/>
            {pending ?
              <button type="button" key="stop" aria-label="停止" title="停止" onClick={() => void chat.cancel().catch(report)}><Icon name="stop"/></button> :
              <button type="submit" key="send" aria-label="发送" title="发送" disabled={!draft.trim() || busy || confirm}><Icon name="send"/></button>}
          </form>
          <footer aria-live="polite">{savedNote ? '已记在小本子里，随时可以修改。' : 'Enter 发送 · Shift + Enter 换行 · 记录保存在本机'}</footer>
        </>
      }
    </main>
  </>
}
