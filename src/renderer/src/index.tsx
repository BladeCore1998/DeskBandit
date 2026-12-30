import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { bandit, type PetBridge, type PetAction, type PetActivity } from '../../shared/bandit.mts'
import type { ChatBridge } from '../../shared/chat.mts'
import { clipMs, isEdgeMotion, isIdleMotion, isTravel, previewAudioWaitMs, type IdleMotion, type PreviewChoice } from '../../shared/motions.mts'
import { demoLineMs, dialogue } from '../../shared/speech.mts'
import type { Voice } from '../../shared/companion.mts'
import { ChatPanel } from './ChatPanel'
import { actionDuration, idleGesture, initialState, presentation, reactTo, wanderEnabled, wanderKey } from './behavior.mts'
import { Bandit, hitBandit } from './Bandit'
import { MotionAudio } from './MotionAudio'
import { layoutSpeech, SpeechBubble } from './SpeechBubble'
import { Shortcuts } from './Shortcuts'
import { InteractionSheet } from './InteractionSheet'
import { isPage, type SheetBridge, type Shortcut } from '../../shared/shortcuts.mts'
import './pet.css'

declare global {
  interface Window { deskBandit: PetBridge; banditChat?: ChatBridge; banditSheet?: SheetBridge }
}
document.title = `DeskBandit · ${bandit.nameZh}`
const desktop = window.deskBandit
const demo = desktop && layoutSpeech({ lines: dialogue, more: false })
type Playback = ReturnType<typeof layoutSpeech> & { index: number; restart: { id: number }; room?: boolean }

// Keep the idle rotation separate from interactions, speech and their timers.
function useIdleMotion(available: boolean) {
  const [motion, setMotion] = useState<IdleMotion>()
  const [wander, setWander] = useState(wanderEnabled)
  const next = useRef(0)
  useEffect(() => {
    function update(event: StorageEvent) {
      if (event.key === wanderKey || event.key === null) setWander(wanderEnabled())
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [])
  useLayoutEffect(() => {
    if (!available) {
      setMotion(undefined)
      return
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number
    function play(gesture: IdleMotion) {
      if (document.hidden || reduce.matches) return
      window.clearTimeout(timer)
      setMotion(gesture)
      timer = window.setTimeout(schedule, clipMs(gesture))
    }
    function schedule() {
      window.clearTimeout(timer)
      setMotion(undefined)
      if (document.hidden || reduce.matches) return
      const breaths = 3 + Math.floor(Math.random() * 4)
      timer = window.setTimeout(() => play(idleGesture(next.current++, wander)), breaths * clipMs('idle'))
    }
    schedule()
    const off = wander ? desktop.onEdge(play) : undefined
    reduce.addEventListener('change', schedule)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      off?.()
      window.clearTimeout(timer)
      reduce.removeEventListener('change', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [available, wander])
  return available ? motion : undefined
}

function Pet() {
  const [state, dispatch] = useReducer(reactTo, initialState)
  const [pressed, setPressed] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [activity, setActivity] = useState<PetActivity>('idle')
  const [confirming, setConfirming] = useState(false)
  const [nodding, setNodding] = useState(false)
  const [count, setCount] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [preview, setPreview] = useState<{ motion: PreviewChoice; step: number }>()
  const player = useRef<HTMLAudioElement>(null)
  const [speech, setSpeech] = useState<Playback>()
  const speechUntil = useRef(0)
  const currentVoice = useRef<Voice>('playful')
  const greeted = useRef(false)
  const press = useRef<{ x: number; y: number; lastScreenX: number; moved: boolean } | null>(null)
  const movement = useRef({ speed: 0, at: 0 })
  const hover = useRef<{ enter?: number; exit?: number; blocked: boolean; fromTray?: boolean }>({ blocked: false })
  const sleeping = state.pose === 'sleep'

  function collapse() {
    window.clearTimeout(hover.current.enter)
    window.clearTimeout(hover.current.exit)
    hover.current = { blocked: true }
    setExpanded(false)
  }
  function choose(item: Shortcut) {
    collapse()
    if (isPage(item)) desktop.openChat(item)
    else desktop.openSheet(item)
  }
  function act(action: PetAction, units = 0) {
    collapse()
    setCount(units)
    setPreview(undefined)
    setNodding(action === 'sleep')
    desktop.observe(sleeping && action === 'pet' ? 'wake' : action)
    dispatch({ action, voice: currentVoice.current })
  }
  useEffect(() => desktop.onAction(act), [sleeping])
  useEffect(() => desktop.onSheetOpen(setSheetOpen), [])
  useEffect(() => desktop.onVoice(value => { currentVoice.current = value }), [])
  useEffect(() => {
    if (greeted.current || state.pose !== 'idle' || activity !== 'idle' || dragging || preview || expanded || confirming) return
    const timer = window.setTimeout(() => {
      greeted.current = true
      if (!document.hidden) desktop.checkIn()
    }, 650)
    return () => window.clearTimeout(timer)
  }, [state.pose, activity, dragging, preview, expanded, confirming])
  useEffect(() => desktop.onActivity(signal => {
    if (signal === 'room-ended') {
      setSpeech(previous => previous?.room ? undefined : previous)
      setActivity(previous => previous === 'done' ? 'idle' : previous)
      return
    }
    if (typeof signal === 'string') {
      setActivity(signal)
      setSpeech(undefined)
      return
    }
    if (sleeping || (document.hidden && !signal.replay)) {
      setActivity('idle')
      setSpeech(undefined)
      return
    }
    const layout = layoutSpeech(signal.speech)
    setActivity(signal.activity)
    setSpeech(previous => {
      if (previous?.room && signal.room) {
        // Queue each gesture with its own sender while the current one plays.
        const pending = previous.pages.slice(previous.index, previous.index + 3)
        return { ...previous, index: 0, pages: [...pending, ...layout.pages], more: layout.more }
      }
      if (previous && !previous.room && !signal.room && !signal.replay) return { ...previous, ...layout }
      return { ...layout, room: signal.room, index: 0, restart: { id: (previous?.restart.id ?? 0) + 1 } }
    })
  }), [sleeping])
  const advance = useCallback(() => {
    setSpeech(previous => {
      if (!previous || previous.index + 1 >= previous.pages.length) return
      return { ...previous, index: previous.index + 1, restart: { id: previous.restart.id + 1 } }
    })
  }, [])
  useEffect(() => {
    if (speech && (sleeping || confirming)) {
      setSpeech(undefined)
      setActivity('idle')
    }
  }, [sleeping, confirming, speech])
  useEffect(() => desktop.onConfirming(setConfirming), [])
  useEffect(() => desktop.onPreview(motion => {
    collapse()
    if (motion !== 'idle') dispatch('settle')
    setPreview(motion === 'idle' ? undefined : { motion, step: 0 })
  }), [])
  useEffect(() => {
    if (!preview || preview.motion === 'dialogue' || !isIdleMotion(preview.motion)) return
    if (document.hidden || ((isTravel(preview.motion) || isEdgeMotion(preview.motion)) && (pressed || expanded || sheetOpen))) {
      setPreview(undefined)
      return
    }
    const stopWhenHidden = () => { if (document.hidden) setPreview(undefined) }
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => document.removeEventListener('visibilitychange', stopWhenHidden)
  }, [preview, pressed, expanded, sheetOpen])
  useEffect(() => {
    desktop.previewChanged(preview?.motion ?? 'idle')
    if (!preview) return
    const { motion, step } = preview
    const audio = motion !== 'dialogue' && isIdleMotion(motion) && !isEdgeMotion(motion) ? player.current : null
    const finish = () => {
      setPreview(motion === 'dialogue' && step + 1 < demo.pages.length ? { motion, step: step + 1 } : undefined)
    }
    // A missing or stalled sound must not hold the pet in its preview.
    const duration = motion === 'dialogue' ? demoLineMs : clipMs(motion)
    const timer = window.setTimeout(finish, duration + (audio ? previewAudioWaitMs : 0))
    const ended = () => { if (audio?.ended) finish() }
    audio?.addEventListener('ended', ended)
    return () => {
      window.clearTimeout(timer)
      audio?.removeEventListener('ended', ended)
    }
  }, [preview])
  useEffect(() => {
    if (speech || !['done', 'noted', 'error'].includes(activity)) return
    const timer = window.setTimeout(() => setActivity('idle'), clipMs(activity === 'error' ? 'shy' : 'proud'))
    return () => window.clearTimeout(timer)
  }, [activity, speech])
  useEffect(() => {
    if (!nodding) return
    // Settle into the curled pose at the lowest point of the head nod.
    const timer = window.setTimeout(() => setNodding(false), clipMs('doze') * 0.64)
    return () => window.clearTimeout(timer)
  }, [nodding])
  useEffect(() => {
    const ms = actionDuration(state.pose, count)
    if (ms === null) return
    const timeout = window.setTimeout(() => {
      dispatch(sleeping ? { action: 'wake', voice: currentVoice.current } : 'settle')
    }, ms)
    return () => window.clearTimeout(timeout)
  }, [state, count, sleeping])

  useEffect(() => {
    let interactive = false
    function leave() {
      const h = hover.current
      if (h.fromTray) return
      window.clearTimeout(h.enter)
      h.enter = undefined
      h.blocked = false
      // Keep the arc available while the mouse is moving across transparent gaps.
      window.clearTimeout(h.exit)
      h.exit = window.setTimeout(() => {
        collapse()
        hover.current.blocked = false
      }, 750)
    }
    function hitTest(x: number, y: number, buttons = 0) {
      const target = document.elementFromPoint(x, y)
      const fur = target instanceof HTMLCanvasElement && hitBandit(target, x, y)
      const hit = !!press.current || !!target?.closest('[data-hit]') || fur
      if (!press.current) {
        if (fur || target?.closest('.charm-button')) {
          const h = hover.current
          h.fromTray = false
          window.clearTimeout(h.exit)
          h.exit = undefined
          if (fur && !h.blocked && !buttons) {
            h.enter ??= window.setTimeout(() => setExpanded(true), 440)
          }
        } else leave()
      }
      if (interactive !== hit) {
        interactive = hit
        desktop.setInteractive(hit)
      }
    }
    function mouse(event: MouseEvent) {
      hitTest(event.clientX, event.clientY, event.buttons)
    }
    const offCursor = desktop.onCursor(point => {
      if (!press.current) hitTest(point?.x ?? -1, point?.y ?? -1)
    })
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') collapse()
    }
    const off = desktop.onShortcuts(() => {
      collapse()
      // The tray may be on a different monitor. Start normal leave handling
      // only after the pointer actually reaches Bandit or a shortcut.
      hover.current.fromTray = true
      hover.current.exit = window.setTimeout(collapse, 8000)
      setExpanded(true)
    })
    window.addEventListener('mousemove', mouse)
    window.addEventListener('mouseup', mouse)
    document.documentElement.addEventListener('mouseleave', leave)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', collapse)
    return () => {
      off()
      offCursor()
      window.clearTimeout(hover.current.enter)
      window.clearTimeout(hover.current.exit)
      window.removeEventListener('mousemove', mouse)
      window.removeEventListener('mouseup', mouse)
      document.documentElement.removeEventListener('mouseleave', leave)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', collapse)
    }
  }, [])

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    if (event.target instanceof HTMLCanvasElement && !hitBandit(event.target, event.clientX, event.clientY)) return
    collapse()
    event.currentTarget.setPointerCapture(event.pointerId)
    setPressed(true)
    press.current = { x: event.clientX, y: event.clientY, lastScreenX: event.screenX, moved: false }
    movement.current = { speed: 0, at: performance.now() }
    desktop.drag('start')
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const p = press.current
    if (!p || !event.isPrimary) return
    // The window is stationary until the pointer moves four local pixels.
    if (!p.moved && Math.hypot(event.clientX - p.x, event.clientY - p.y) >= 4) {
      p.moved = true
      setPreview(undefined)
      setDragging(true)
    }
    if (p.moved) {
      const at = performance.now()
      const speed = (event.screenX - p.lastScreenX) / Math.max(1, at - movement.current.at)
      movement.current = { speed, at }
      p.lastScreenX = event.screenX
      desktop.drag('move')
    }
  }

  function finish(cancelled: boolean) {
    const p = press.current
    if (!p) return
    press.current = null
    setPressed(false)
    desktop.drag('end')
    setDragging(false)
    if (!cancelled && !p.moved) act('pet')
  }

  const sample = preview?.motion === 'dialogue' ? demo.pages[preview.step] : undefined
  const line = speech?.pages[speech.index]
  const feedback = presentation(state, dragging, preview?.motion === 'dialogue' ? undefined : preview?.motion,
    activity, confirming, line?.action)
  const page = !dragging && (sample || (feedback.speaking ? line : undefined))
  const motion = page ? page.action : feedback.motion
  const message = page ? '' : feedback.message
  const token = page ? preview ?? speech?.restart : undefined
  const idle = useIdleMotion(motion === 'idle' && !pressed && !expanded && !sheetOpen)
  const pose = motion === 'sleep' && nodding && !preview ? 'doze' : idle ?? motion
  const welcome = state === initialState && motion === 'greet'
  const restart = token ?? preview ?? (motion === 'happy' || motion === 'snack' || motion === 'dance' ? state : undefined)
  const next = !!speech && speech.index + 1 < speech.pages.length
  const finishSpeech = useCallback(() => {
    setSpeech(undefined)
    setActivity('idle')
  }, [])
  return (
    <main className={`stage ${state.pose}${dragging ? ' dragging' : ''}`} data-activity={activity}>
      <MotionAudio pose={pose} state={state} preview={preview} speech={token} count={count} player={player}/>
      {page && !expanded && <SpeechBubble page={page} speechUntil={speechUntil}
        key={sample ? 'demo' + preview?.step : 'line' + speech?.restart.id}
        advance={sample ? undefined : next ? advance : finishSpeech} next={next}
        more={speech?.more} waiting={!next && activity === 'replying'}/>}
      {message && !dragging && !expanded && (
        <div className="bubble" role="status" key={motion + state.pats}>
          <strong>{message}</strong>
          {welcome && <div className="shortcuts">
            <button className="chat-link" data-hit="" onClick={() => desktop.openChat()}>和我聊聊</button>
            <button className="chat-link" data-hit="" onClick={() => desktop.openChat('album')}>动作簿</button>
          </div>}
          {motion === 'confirm' && <button className="chat-link" data-hit="" onClick={() => desktop.openChat()}>查看详情 ↗</button>}
        </div>
      )}
      <button
        className="pet"
        aria-label={`${bandit.species}${bandit.nameZh}，${sleeping ? '叫醒' : '摸摸头'}`}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={event => { if (event.button === 0) finish(false) }}
        onLostPointerCapture={() => finish(true)}
        onPointerCancel={() => finish(true)}
        onClick={event => { if (event.detail === 0) act('pet') }}
        aria-expanded={expanded}
        onContextMenu={event => {
          event.preventDefault()
          collapse()
          if (!expanded && !press.current) setExpanded(true)
        }}
        onKeyDown={event => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setExpanded(true)
          }
        }}
      >
        <Bandit pose={pose} restart={restart} movement={movement} speechUntil={page ? speechUntil : undefined}
          previewAudio={preview && isIdleMotion(pose) && !isEdgeMotion(pose) ? player : undefined} />
      </button>
      {expanded && !dragging && <Shortcuts sleeping={sleeping} onChoose={choose}/>}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  window.banditSheet ? <InteractionSheet bridge={window.banditSheet}/> :
  window.banditChat ? <ChatPanel chat={window.banditChat}/> : <Pet />
)
