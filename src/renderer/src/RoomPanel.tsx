import { Fragment, useEffect, useRef, useState, type ClipboardEvent } from 'react'
import type { ChatBridge } from '../../shared/chat.mts'
import { fixedRoomCode, invitationLink, parseInvitation, roomCode, roomEndpoint, type RoomInvitation } from '../../shared/room-invite.mts'
import { actions, stickers, roomLine, type RoomCapabilities, type RoomLine, type SavedRoomLine, type RoomJoin, type RoomPost, type Roster } from '../../shared/room.mts'
import type { Gesture } from '../../shared/speech.mts'
import { Icon } from './ChatIcon'
import { Bandit } from './Bandit'
import { CodeInput, InvitationCard } from './RoomCode'
import { Entry, RoomArchive, Sticker } from './RoomMessages'
import './room.css'

const profileKey = 'deskbandit.room'

type Mode = 'off' | 'local' | 'server'
type Profile = { name: string; pet: string; address: string; lastRoom?: string; mode?: Mode }

function hasRoomModel(capabilities: RoomCapabilities | undefined, fixed: boolean) {
  return fixed ? capabilities?.serverAI : capabilities?.dynamicAI
}

function loadProfile(): Profile {
  try {
    const { name, pet, address, lastRoom, mode } = JSON.parse(localStorage.getItem(profileKey) ?? '{}')
    if ([name, pet, address].every(value => typeof value === 'string')) return { name, pet, address, lastRoom, mode }
  } catch { /* A missing or unreadable profile should never prevent joining. */ }
  return { name: '', pet: '', address: '' }
}

// Remember which invitation the user accepted without persisting its bearer code.
async function roomFingerprint(link: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(link))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function RoomPanel({ chat, configured, back, invitation, consumed }: {
  chat: ChatBridge; configured: boolean; back(): void; invitation?: RoomInvitation; consumed(): void
}) {
  const [profile, setProfile] = useState(loadProfile)
  const [code, setCode] = useState('')
  const [inviteId, setInviteId] = useState<string>()
  const [creating, setCreating] = useState(false)
  const [archive, setArchive] = useState(false)
  const [customCode, setCustomCode] = useState('')
  const [managing, setManaging] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [mode, setMode] = useState<Mode>(configured ? 'local' : 'off')
  const [fromLink, setFromLink] = useState(false)
  const [notice, setNotice] = useState('')
  const [checking, setChecking] = useState(false)
  const [capabilities, setCapabilities] = useState<RoomCapabilities>()
  const [expanded, setExpanded] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [fixed, setFixed] = useState(false)
  const [serverBusy, setServerBusy] = useState<Record<number, boolean>>({})
  const [joining, setJoining] = useState(false)
  const [roster, setRoster] = useState<Roster>()
  const [messages, setMessages] = useState<(RoomLine | SavedRoomLine)[]>([])
  const [draft, setDraft] = useState('')
  const [invite, setInvite] = useState<number | 'all'>()
  const [thinking, setThinking] = useState(false)
  const [panel, setPanel] = useState<'sticker' | 'action' | 'invite'>()
  const [error, setError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const connected = !!roster
  const access = roster?.access
  const owner = roster?.members.find(m => m.id === access?.owner)
  const canRotate = !!owner && owner.id === roster?.self
  const offersModel = hasRoomModel(capabilities, fixed && !creating)
  const plainHTTP = roomEndpoint(profile.address)?.startsWith('ws://')
  const openingLink = !!invitation && !connected
  const ready = !!roster && roster.members.length >= 2
  const chatting = ready && !managing
  const eligible = roster?.members.filter(m => m.ai) ?? []
  const selected = eligible.find(m => m.id === invite)
  const group = !!roster && roster.members.length > 2

  useEffect(() => {
    let current: Roster | undefined
    const off = chat.onRoom(event => {
      switch (event.type) {
        case 'history':
          if (current) setMessages(event.entries)
          return
        case 'access':
          if (!current) return
          current = { ...current, access: event.access }
          setRoster(current)
          setCode(event.access.code)
          setInviteId(event.access.inviteId)
          setRotating(false)
          setError('')
          setNotice('邀请码已更新，旧链接已失效')
          return
        case 'code-error':
          setRotating(false)
          setError(event.reason === 'taken' ? '邀请码已占用，请换一个。' :
            event.reason === 'owner' ? '只有房主可以换码。' : '房间成员已变化，请重试。')
          return
        case 'model':
          setServerBusy(prev => ({ ...prev, [event.sender]: event.status === 'thinking' }))
          if (event.status === 'failed') setError('房间模型暂时无法回答，仍可继续聊天。')
          if (event.status === 'limited') setError('房间模型邀请过于频繁，请稍后再试。')
          return
        case 'notice': setError(event.message); return
        case 'thinking': setThinking(event.busy); return
        case 'closed':
        case 'room':
          setManaging(event.type === 'room' && event.pair === 1 && event.access?.owner === event.self)
          setRotating(false)
          if (event.type === 'room') {
            setCreating(false)
            setCustomCode('')
            setFromLink(false)
            if (event.access) {
              setFixed(false)
              setCode(event.access.code)
              setInviteId(event.access.inviteId)
            }
          } else {
            setNotice('')
          }
          setServerBusy({})
          setShowCode(false)
          setJoining(false)
          current = event.type === 'room' ? event : undefined
          setRoster(current)
          setExpanded(false)
          setError(event.type === 'closed' ? event.message : '')
          if (!current) setMessages([])
          if (!current || current.members.length < 2) setDraft('')
          setPanel(undefined)
          setThinking(false)
          setInvite(undefined)
          return
        default: {
          // Keep the original names if someone leaves and a seat is reused.
          const snapshot = current
          if (snapshot) setMessages(prev => [...prev.slice(-99), roomLine(event, snapshot)])
        }
      }
    })
    return () => { off(); void chat.leaveRoom() }
  }, [chat])
  const currentLink = invitationLink({ address: profile.address, code: code.trim(), inviteId })
  useEffect(() => {
    if (!connected || !currentLink) return
    const { name, pet, address } = profile
    let stale = false
    void roomFingerprint(currentLink).then(lastRoom => {
      if (!stale) localStorage.setItem(profileKey, JSON.stringify({ name, pet, address, lastRoom, mode }))
    }).catch(() => { /* Session only. */ })
    return () => { stale = true }
  }, [connected, currentLink, profile, mode])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!invitation || checking || joining) return
    const link = invitationLink(invitation)!
    if (connected) {
      if (link === currentLink) consumed()
      return
    }
    let cancelled = false
    void roomFingerprint(link).catch(() => '').then(async hash => {
      if (cancelled) return
      const saved = loadProfile()
      const returning = hash && hash === saved.lastRoom && saved.name && saved.pet
      fillInvitation(invitation)
      const shared = returning && saved.mode === 'server'
        ? await chat.checkRoom(invitation.address).catch(() => undefined) : undefined
      if (cancelled) return
      consumed()
      if (returning && saved.mode === 'server') {
        setCapabilities(shared)
        if (!hasRoomModel(shared, fixedRoomCode.test(invitation.code))) {
          setMode('off')
          setError('上次使用的房间模型暂不可用，请选择参与方式。')
          return
        }
      }
      if (returning && (saved.mode === 'off' || saved.mode === 'server' || (saved.mode === 'local' && configured))) {
        setProfile({ ...saved, address: invitation.address })
        setMode(saved.mode)
        void join(invitation, saved, saved.mode)
      }
    })
    return () => { cancelled = true }
  }, [invitation, checking, joining, connected, configured])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages, panel, expanded, managing])
  useEffect(() => { if (chatting) box.current?.focus() }, [chatting])

  function report(reason: unknown) {
    setError(reason instanceof Error ? reason.message.split('Error: ').at(-1)! : '操作失败，请重试。')
  }
  function fillInvitation(link: RoomInvitation) {
    setArchive(false)
    setProfile(current => ({ ...current, address: link.address }))
    setCreating(false)
    setInviteId(link.inviteId)
    setCode(link.code)
    setFixed(fixedRoomCode.test(link.code))
    setShowCode(false)
    setFromLink(true)
    setError('')
    setCapabilities(undefined)
    if (mode === 'server') setMode('off')
  }
  function editCode(value: string, long = fixed) {
    setCode(value)
    if (mode === 'server' && !hasRoomModel(capabilities, long)) setMode('off')
    setFixed(long)
    setInviteId(undefined)
    setFromLink(false)
    setError('')
  }
  function pasteInvitation(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text').trim()
    const link = parseInvitation(text)
    if (link) {
      e.preventDefault()
      fillInvitation(link)
    } else if (text.includes('#') || text.startsWith('deskbandit:')) {
      e.preventDefault()
      setError('邀请链接无效，请复制完整的链接。')
    } else if (e.currentTarget.name === 'roomCode' && !creating && fixedRoomCode.test(text)) {
      e.preventDefault()
      editCode(text, true)
    }
  }
  function selectCreate(value: boolean) {
    setArchive(false)
    setCreating(value)
    setShowCode(false)
    setError('')
    if (mode === 'server' && !hasRoomModel(capabilities, fixed && !value)) setMode('off')
  }
  async function copyInvitation(codeOnly = false) {
    try {
      await chat.copyInvitation(codeOnly)
      setNotice(codeOnly ? '已复制邀请码，请私下分享' : '已复制邀请链接，请私下分享')
    } catch (err) { report(err) }
  }
  function toggleAccess() {
    setManaging(!managing)
    setPanel(undefined)
    setExpanded(false)
    setError('')
  }
  async function rotate(replacement: string) {
    if (!roster || !canRotate || rotating) return
    if (replacement && !roomCode.test(replacement)) return setError('请填满 5 位字母，或留空随机换码。')
    setError('')
    setNotice('')
    setRotating(true)
    try { await chat.rotateCode(roster.pair, replacement) }
    catch (err) { setRotating(false); report(err) }
  }
  async function switchRoom() {
    await chat.leaveRoom()
    setRoster(undefined)
    setMessages([])
    setDraft('')
    setNotice('')
    setManaging(false)
    setInvite(undefined)
    setPanel(undefined)
  }
  async function check() {
    setChecking(true)
    setError('')
    try {
      const result = await chat.checkRoom(profile.address)
      if (mode === 'server' && !hasRoomModel(result, fixed && !creating)) setMode('off')
      setCapabilities(result)
    } catch (err) {
      if (mode === 'server') setMode('off')
      setCapabilities(undefined)
      report(err)
    } finally { setChecking(false) }
  }
  async function join(link: RoomInvitation, identity = profile, choice = mode, create = false) {
    if (joining || checking) return
    const input: RoomJoin = {
      name: identity.name.trim(), pet: identity.pet.trim(), address: link.address.trim(),
      code: link.code.trim(), inviteId: link.inviteId, create, ai: choice !== 'off', serverAI: choice === 'server'
    }
    setError('')
    setJoining(true)
    try { await chat.joinRoom(input) }
    catch (err) { setJoining(false); report(err) }
  }
  async function send(post: RoomPost) {
    if (!roster || !ready) return
    setError('')
    try {
      await chat.postRoom(roster.pair, post)
      setPanel(undefined)
      if (post.type === 'chat') {
        setDraft(current => current === post.text ? '' : current)
        setInvite(undefined)
      }
      box.current?.focus()
    } catch (err) { report(err) }
  }
  function submit() {
    if (draft.trim()) void send({ type: 'chat', text: draft, ask: invite !== undefined, target: selected?.id })
  }
  function chooseInvite(value: number | 'all' | undefined) {
    setInvite(value)
    setPanel(undefined)
    box.current?.focus()
  }

  return <main className="chat-shell room-shell" onKeyDown={e => {
    if (e.key === 'Escape' && managing && !e.nativeEvent.isComposing) toggleAccess()
  }}>
    <header>
      {!roster && <button title="返回对话" aria-label="返回对话" onClick={back}><Icon name="back"/></button>}
      {!roster ? <div className="room-tabs" role="group" aria-label="选择入房方式">
        <button name="joinTab" disabled={joining || checking || openingLink} aria-pressed={!archive && !creating}
          onClick={() => selectCreate(false)}>加入房间</button>
        <button name="createTab" disabled={joining || checking || openingLink} aria-pressed={!archive && creating}
          onClick={() => selectCreate(true)}>创建房间</button>
        <button name="historyTab" disabled={joining || checking || openingLink} aria-pressed={archive}
          onClick={() => setArchive(true)}>本机记录</button>
      </div> : <div className="chat-title">
        <strong>多人聊天</strong>
        {roster && <span className={ready ? 'room-online ready' : 'room-online'}>
          {roster.members.length} / {roster.capacity} 在线
        </span>}
      </div>}
      {roster && <button className="room-share" onClick={() => void copyInvitation()} title="复制邀请链接" aria-label="复制邀请链接">
        <Icon name="link"/><span>{notice.startsWith('已复制邀请链接') ? '已复制' : '邀请朋友'}</span>
      </button>}
      {roster && <button className="room-exit" onClick={back}>退出房间</button>}
      <button aria-label="关闭" title="关闭" onClick={() => window.close()}><Icon name="close"/></button>
    </header>
    {!roster && archive ? <RoomArchive chat={chat}/> : !roster ? <form className="setup room-setup" onSubmit={e => {
      e.preventDefault()
      if (openingLink) return
      const value = creating ? customCode : code.trim()
      if (!creating && fixed) {
        if (!fixedRoomCode.test(value)) return setError('固定房间请填写管理员提供的 16～128 位长码。')
      } else if (value && !roomCode.test(value)) return setError('邀请码请用 5 位大写英文字母。')
      void join({ address: profile.address, code: value, inviteId: creating ? undefined : inviteId }, profile, mode, creating)
    }}>
      <div className="room-intro">
        <div><h1>{creating ? '开个房间，邀请朋友' : fromLink ? '朋友邀请你加入群聊' : '带上班迪，一起聊'}</h1>
          <p>{creating ? '创建后分享邀请码，等朋友来碰爪' :
            fromLink ? '地址和邀请码已填好，请确认你信任此服务器' : '输入公网 IP 和端口，或粘贴邀请链接'}</p></div>
        <Bandit pose={joining ? 'rub' : 'greet'} size={170}/>
      </div>
      <div className="room-names">
        <label>班迪的名字
          <input name="roomPet" required autoFocus autoComplete="off" placeholder="例如 栗子" maxLength={16}
            disabled={joining || openingLink} value={profile.pet} onChange={e => setProfile({ ...profile, pet: e.target.value })}/>
        </label>
        <label>你的昵称
          <input name="roomName" required autoComplete="off" placeholder="例如 阿星" maxLength={16}
            disabled={joining || openingLink} value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })}/>
        </label>
      </div>
      <div className="room-address">
        <label>联机服务器 {capabilities && <small>最多 {capabilities.capacity} 人 · {offersModel ? '提供房间模型' : '仅转发消息'}</small>}
          <input name="roomAddress" required inputMode="url" autoComplete="off" maxLength={2048} spellCheck={false}
            placeholder="例如 203.0.113.7:8000" disabled={joining || checking || openingLink} value={profile.address}
            onPaste={pasteInvitation}
            onChange={e => {
              setProfile({ ...profile, address: e.target.value })
              if (fromLink || inviteId || fixed) setCode('')
              setFromLink(false)
              setInviteId(undefined)
              setCapabilities(undefined)
              setError('')
              if (mode === 'server') setMode('off')
            }}/>
        </label>
        <button type="button" name="checkRoom" title="检查人数上限和房间模型" onClick={check}
          disabled={!profile.address.trim() || checking || joining || openingLink}>{checking ? '检查中' : '检测'}</button>
      </div>
      <div className="room-code">
        <div className="code-label">
          <strong>{creating ? '自定义邀请码' : fixed ? '固定房间长码' : '房间邀请码'}</strong>
          <small>{creating ? '5 位字母，留空随机生成' : fixed ? '区分大小写' : '5 位字母，自动大写'}</small>
          {!creating && <button type="button" name="switchCode" disabled={joining || openingLink}
            onClick={() => { editCode('', !fixed); setShowCode(false) }}>{fixed ? '用五位码' : '用固定长码'}</button>}
        </div>
        {!creating && fixed ? <>
          <input name="roomCode" aria-label="固定房间长码" required type={showCode ? 'text' : 'password'}
            autoComplete="new-password" spellCheck={false} placeholder="管理员提供的 16～128 位长码" maxLength={128}
            disabled={joining || openingLink} value={code} onChange={e => editCode(e.target.value)} onPaste={pasteInvitation}/>
          <button type="button" className="code-eye" onClick={() => setShowCode(!showCode)} aria-label={showCode ? '隐藏邀请码' : '显示邀请码'}>
            <Icon name={showCode ? 'hide' : 'eye'}/>
          </button>
        </> : <CodeInput name="roomCode" label={creating ? '自定义邀请码' : '房间邀请码'} required={!creating}
          disabled={joining || openingLink} value={creating ? customCode : code} onPaste={pasteInvitation}
          onChange={creating ? setCustomCode : editCode} onError={setError}/>}
      </div>
      <fieldset className="room-choice" disabled={joining || checking || openingLink}>
        <legend>班迪如何参与？</legend>
        <div>
          <button type="button" name="roomAI" disabled={!configured} title={configured ? '使用自己的模型' : '请先返回聊天设置配置模型'}
            aria-pressed={mode === 'local'} onClick={() => setMode('local')}>本机模型</button>
          <button type="button" aria-pressed={mode === 'off'} onClick={() => setMode('off')}>仅陪伴</button>
          {offersModel && <button type="button" name="serverAI" aria-pressed={mode === 'server'} onClick={() => setMode('server')}>房间模型</button>}
        </div>
        <small aria-live="polite">{mode === 'off' ? '可以聊天和发表情，你的班迪只做动作。' :
          mode === 'server' ? '群友可邀请你的班迪，由房间服务器调用模型。' :
          '群友可邀请你的班迪回答，使用你的模型额度。'}</small>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={joining || checking || openingLink}>{openingLink ? '正在打开邀请…' : joining ? '正在连接…' : creating ? '创建房间' : '加入房间'}<Icon name="enter"/></button>
      <small className="room-privacy" aria-live="polite">{plainHTTP
        ? 'HTTP 明文传输 · 记录保存在本机 · 受邀模型可见近期群聊'
        : '记录保存在本机 · 受邀模型可见近期群聊，私聊保持独立'}</small>
    </form> : <>
      {invitation && currentLink !== invitationLink(invitation) && <div className="room-switch">
        <span>收到来自 {invitation.address} 的邀请</span>
        <button onClick={consumed}>留在这里</button>
        <button onClick={switchRoom}>退出并查看</button>
      </div>}
      {notice && !managing && <div className="room-copied" role="status">{notice}</div>}
      {access && owner && <section className="room-access">
        <button className="access-toggle" aria-expanded={managing} onClick={toggleAccess}>
          <span>房主 · {owner.name}{canRotate && '（我）'}</span>
          <b>{managing ? ready ? '返回聊天' : '收起邀请码' : canRotate ? '管理邀请码' : '查看邀请码'}<Icon name="chevron"/></b>
        </button>
      </section>}
      {group && <button className="room-roster" aria-expanded={expanded} onClick={() => {
        setManaging(false)
        setExpanded(!expanded)
        setPanel(undefined)
      }}>
        <Icon name="room"/><span>{roster.members.map(m => m.name).join('、')}</span>
        <b>{expanded ? '收起' : '查看成员'}</b>
      </button>}
      {(!group || expanded) && <div className="room-members">
        {roster.members.map(m => {
          const busy = serverBusy[m.id] || (m.id === roster.self && thinking)
          return <div className="room-member" key={m.id}>
            <div className="room-face"><Bandit pose={busy ? 'think' : m.id === roster.self ? 'happy' : 'greet'} size={100} still={!busy}/></div>
            <div>
              <strong title={m.name}>{m.name}{m.id === roster.self && <span> 我</span>}</strong>
              <small title={m.pet}>{m.pet} · {busy ? '思考中…' : m.serverAI ? '房间模型' : m.ai ? '本机模型' : '仅陪伴'}</small>
            </div>
          </div>
        })}
        {!ready && <div className="room-waiting"><Icon name="room"/>等待朋友加入</div>}
      </div>}
      {managing && access ? <InvitationCard key={access.inviteId} code={access.code} address={profile.address}
        notice={notice} copy={copyInvitation} rotate={canRotate ? rotate : undefined} rotating={rotating} onError={setError}/>
        : <div className="chat-log" ref={log} role="log">
        {!messages.length && <div className="welcome">
          <Bandit pose={ready ? 'greet' : 'rub'} size={220}/>
          <h1>{ready ? '和大家打个招呼吧！' : '等朋友来碰爪'}</h1>
          <p>{ready ? '试试发个表情，大家的班迪都会回应' : '把邀请链接发给朋友，点开就能来碰爪'}</p>
          {!ready && <button className="room-greet" onClick={() => void copyInvitation()}><Icon name="link"/>复制邀请链接</button>}
          {ready && <button className="room-greet" onClick={() => void send({ type: 'action', action: 'greet' })}>
            <Icon name="paw"/>挥挥爪
          </button>}
        </div>}
        {messages.map((entry, index) => <Fragment key={'localId' in entry ? 'saved-' + entry.localId : entry.message.id}>
          <Entry line={entry}/>
          {'localId' in entry && (index === messages.length - 1 || !('localId' in messages[index + 1])) &&
            <div className="room-history-end">以上为本机历史记录</div>}
        </Fragment>)}
      </div>}
      {error && <p role="alert">{error}</p>}
      {chatting && <div className="room-tools" onClick={() => setExpanded(false)}>
        <button aria-pressed={panel === 'sticker'} onClick={() => setPanel(panel === 'sticker' ? undefined : 'sticker')}><Icon name="smile"/>表情</button>
        <button aria-pressed={panel === 'action'} onClick={() => setPanel(panel === 'action' ? undefined : 'action')}><Icon name="paw"/>动作</button>
        {eligible.length > 0 && <button aria-pressed={!!invite || panel === 'invite'}
          onClick={() => invite ? chooseInvite(undefined) : setPanel(panel === 'invite' ? undefined : 'invite')}>
          <Icon name="spark"/><span>{selected ? '@' + selected.pet : invite ? '全部班迪' : '邀请班迪'}</span>{invite && ' ×'}
        </button>}
      </div>}
      {panel === 'invite' && <div className="room-invite">
        {eligible.map(m => <button key={m.id} onClick={() => chooseInvite(m.id)}>
          <strong>@{m.pet}</strong><small>{m.name}{m.id === roster.self && ' · 我'}</small>
        </button>)}
        {eligible.length > 1 && <button name="inviteAll" onClick={() => chooseInvite('all')}>全部班迪 · {eligible.length} 只</button>}
      </div>}
      {panel === 'sticker' && <div className="room-stickers">
        {Object.entries(stickers).map(([id, item]) =>
          <button key={id} title={item.label} aria-label={item.label} onClick={() => void send({ type: 'sticker', sticker: Number(id) })}>
            <Sticker id={Number(id)} still/>
          </button>)}
      </div>}
      {panel === 'action' && <div className="room-actions">
        {Object.entries(actions).map(([action, label]) =>
          <button key={action} onClick={() => void send({ type: 'action', action: action as Gesture })}><Bandit pose={action as Gesture} size={90} still/>{label}</button>)}
      </div>}
      {chatting && <form className="composer" onSubmit={event => { event.preventDefault(); submit() }}>
        <textarea name="roomMessage" aria-label="房间消息" ref={box} rows={2} maxLength={1000}
          placeholder={invite ? '想问班迪什么？' : '和朋友说点什么…'}
          value={draft} onChange={e => setDraft(e.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault()
              submit()
            }
          }}/>
        <button aria-label="发送到房间" title="发送到房间" type="submit" disabled={!draft.trim()}>
          <Icon name="send"/>
        </button>
      </form>}
      <footer>{invite ? '下一条文字将邀请' + (selected?.pet ?? eligible.length + ' 只班迪') + '回答' :
        group && thinking ? profile.pet + '正在思考…' : '记录保存在本机 · 退出后可在「本机记录」查看'}</footer>
    </>}
  </main>
}
