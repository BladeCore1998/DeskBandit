import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatBridge } from '../../shared/chat.mts'
import { actions, stickers, type RoomLine, type RoomPage, type RoomSummary, type SavedRoomLine } from '../../shared/room.mts'
import { gestures } from '../../shared/speech.mts'
import { Bandit } from './Bandit'
import { Icon } from './ChatIcon'

const gifs = import.meta.glob<string>('../../../resources/stickers/GIF/*.gif', {
  eager: true, query: '?url', import: 'default'
})
const images = new Map(Object.entries(gifs).map(([path, url]) => [Number(path.split('/').at(-1)?.slice(0, 2)), url]))
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

export function Sticker({ id, still = false }: { id: number; still?: boolean }) {
  const src = images.get(id)
  const { action, label } = stickers[id]
  return src ? <img src={src} alt={label} draggable={false}/> :
    <span className="room-fallback"><Bandit pose={action} size={168} still={still}/>{label}</span>
}

export function Entry({ line }: { line: RoomLine | SavedRoomLine }) {
  const { message, mine, name, pet, targetPet } = line
  const ai = message.type === 'ai'
  return <div className={'room-entry' + (mine ? ' mine' : '') + (ai ? ' ai' : '')}>
    <small>{ai ? <>{pet} <b>AI</b></> : name}
      {message.type === 'chat' && message.ask && <span>{targetPet ? '@' + targetPet : '邀请全部班迪'}</span>}
      {'time' in line && <time>{date.format(line.time)}</time>}</small>
    {message.type === 'sticker' ? <Sticker id={message.sticker} still={'time' in line}/> :
      <div className={mine ? 'question' : 'answer'}>
        {message.type === 'action' ? <><Bandit pose={message.action} size={168} still/>
          {actions[message.action] ?? gestures[message.action]}</> : message.text}
      </div>}
  </div>
}

function preview({ message, name, pet }: RoomLine) {
  const content = message.type === 'sticker' ? '[表情] ' + stickers[message.sticker].label
    : message.type === 'action' ? '[动作] ' + (actions[message.action] ?? gestures[message.action]) : message.text
  return (message.type === 'ai' ? pet + ' (AI)' : name) + ' · ' + content
}

function title(room: RoomSummary) {
  return (room.dynamic ? '动态房间' : '固定房间') + ' #' + room.number + ' · ' + room.server
}

export function RoomArchive({ chat }: { chat: ChatBridge }) {
  const [rooms, setRooms] = useState<RoomSummary[]>()
  const [selected, setSelected] = useState<RoomSummary>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    chat.roomList().then(list => { if (active) setRooms(list) })
      .catch(() => { if (active) setError('无法读取本机群聊记录。') })
    return () => { active = false }
  }, [chat])

  if (selected) return <Transcript room={selected} chat={chat} back={() => setSelected(undefined)}
    cleared={() => {
      setRooms(rooms?.filter(room => room.key !== selected.key))
      setSelected(undefined)
    }}/>
  return <div className="chat-log archive-list">
    {error ? <p role="alert">{error}</p> : !rooms ? <p role="status">正在读取…</p> :
      !rooms.length ? <div className="welcome">
        <Bandit pose="greet" size={220} still/>
        <h1>还没有群聊记录</h1>
        <p>参加群聊后，这台电脑收到的消息会按房间保存在这里。</p>
      </div> : <>
        <p>只显示这台电脑收到的消息。查看记录不会进入房间。</p>
        {rooms.map(room => <button key={room.key} className="archive-item" onClick={() => setSelected(room)}>
          <strong>{title(room)}</strong><time>{date.format(room.latest.time)}</time>
          <span>{preview(room.latest)}</span><small>{room.count} 条</small>
        </button>)}
      </>}
  </div>
}

function Transcript({ room, chat, back, cleared }: {
  room: RoomSummary; chat: ChatBridge; back(): void; cleared(): void
}) {
  const [page, setPage] = useState<RoomPage>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const previousHeight = useRef(0)

  useEffect(() => {
    let active = true
    chat.roomHistory(room.key).then(data => { if (active) setPage(data) })
      .catch(() => { if (active) setError('无法读取此房间的记录。') })
    return () => { active = false }
  }, [chat, room.key])
  useLayoutEffect(() => {
    const el = log.current
    if (el && page) el.scrollTop += el.scrollHeight - previousHeight.current
  }, [page])

  async function earlier() {
    if (!page?.more || busy) return
    setBusy(true)
    setError('')
    try {
      const older = await chat.roomHistory(room.key, page.entries[0].localId)
      previousHeight.current = log.current?.scrollHeight ?? 0
      setPage({ entries: [...older.entries, ...page.entries], more: older.more })
    } catch { setError('无法读取更早的消息。') }
    finally { setBusy(false) }
  }
  async function clear() {
    setBusy(true)
    setError('')
    try {
      await chat.clearRoomHistory(room.key)
      cleared()
    } catch { setError('清空失败，请重试。'); setBusy(false) }
  }
  return <>
    <div className="archive-bar">
      <button onClick={back} disabled={busy} aria-label="返回房间记录"><Icon name="back"/></button>
      <strong>{title(room)}</strong><small>{room.count} 条</small>
      <button aria-label="清空此房间记录" title="清空此房间记录" disabled={busy}
        onClick={() => setConfirm(!confirm)}><Icon name="clear"/></button>
    </div>
    {confirm && <div className="clear-prompt">
      <span>清空本机此房间的所有记录？</span>
      <button disabled={busy} onClick={() => setConfirm(false)}>取消</button>
      <button disabled={busy} onClick={clear}>清空</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="chat-log" ref={log}>
      {page?.more && <button className="archive-earlier" disabled={busy} onClick={earlier}>查看更早的消息</button>}
      {page?.entries.map(line => <Entry key={line.localId} line={line}/>)}
    </div>
  </>
}
