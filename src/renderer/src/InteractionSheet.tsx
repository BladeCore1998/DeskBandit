import { useEffect, useState } from 'react'
import { bandit } from '../../shared/bandit.mts'
import { desktopLabels, sheets, type SheetBridge } from '../../shared/shortcuts.mts'
import { Bandit } from './Bandit'
import { Charm } from './Charm'
import { VolumeControl } from './MotionAudio'
import { SoftwareUpdate } from './SoftwareUpdate'
import type { UpdateStatus } from '../../shared/updates.mts'
import { wanderEnabled, wanderKey } from './behavior.mts'
import './sheet.css'

const cards = {
  feed: { pose: 'snack', description: '这一包，分几口吃？', confirm: `喂给${bandit.nameZh}` },
  dance: { pose: 'dance', description: '每轮 5 秒', confirm: '开始跳舞' },
  sleep: { pose: 'sleep', description: '要眯多久呢？', confirm: `让${bandit.nameZh}打盹` },
  wake: { pose: 'sleep', description: `${bandit.nameZh}还在睡梦中。`, confirm: '轻轻叫醒' }
} as const

const tools = ['hide', 'home', 'folder', 'exit'] as const

export function InteractionSheet({ bridge }: { bridge: SheetBridge }) {
  const { kind, choose } = bridge
  const [choice, setChoice] = useState(0)
  const [leaving, setLeaving] = useState(bridge.confirmExit)
  const [wander, setWander] = useState(wanderEnabled)
  const [software, setSoftware] = useState(bridge.software)
  const [status, setStatus] = useState<UpdateStatus>()
  useEffect(() => {
    if (kind !== 'settings' || bridge.confirmExit) return
    const off = bridge.onUpdate(setStatus)
    void bridge.update('status').then(setStatus)
    return off
  }, [bridge, kind])
  const { options } = sheets[kind]
  const title = leaving ? desktopLabels.exit : software ? '软件更新' : sheets[kind].title
  const card = kind === 'settings' ? undefined : cards[kind]
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') window.close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  return <main className={'sheet sheet-' + kind} aria-label={title}>
    <header>
      <Charm name={leaving ? 'exit' : kind}/>
      <h1>{title}</h1>
      <button aria-label="关闭" className="dismiss" onClick={() => window.close()}>
        <svg viewBox="0 0 20 20" width="16" height="16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="m4 4 12 12m0-12L4 16"/>
        </svg>
      </button>
    </header>
    {card ? <>
      <div className="sheet-scene">
        <Bandit pose={card.pose} size={192}/>
        <span>{card.description}</span>
      </div>
      {options.length > 1 && <div className="sheet-options" role="group" aria-label={title}>
        {options.map((label, i) => <button key={label} aria-pressed={choice === i}
          onClick={() => setChoice(i)}>{label}</button>)}
      </div>}
      <button className="commit" onClick={() => choose(choice)}>{card.confirm}</button>
    </> : leaving ? <div className="exit-check">
      <strong>要让{bandit.nameZh}离开桌面吗？</strong>
      <p>退出前请先保存还在编辑的内容。</p>
      <div className="sheet-options">
        <button onClick={() => bridge.confirmExit ? window.close() : setLeaving(false)}>取消</button>
        <button className="commit" onClick={() => choose(3)}>确认退出</button>
      </div>
    </div> : software && status ? <SoftwareUpdate state={status} back={() => setSoftware(false)}
      action={command => { void bridge.update(command) }}/> : <>
      <VolumeControl/>
      <label className="wander">
        <input type="checkbox" checked={wander} aria-label="闲逛" onChange={event => {
          const enabled = event.currentTarget.checked
          localStorage.setItem(wanderKey, String(enabled))
          setWander(enabled)
        }}/>
        闲逛
        <span>空闲时四处走走，偶尔在边上探头</span>
      </label>
      <div className="tool-grid">
        {options.map((label, i) => <button key={label} onClick={() => i === 3 ? setLeaving(true) : choose(i)}>
          <Charm name={i === 0 && bridge.petHidden ? 'show' : tools[i]}/>
          {i === 0 && bridge.petHidden ? desktopLabels.show : label}
        </button>)}
      </div>
      <button className="software-link" onClick={() => setSoftware(true)}>
        软件更新 <span>{status?.phase === 'ready' ? '重启升级' : status?.next || status?.version} ›</span>
      </button>
      <p>隐藏后，点托盘里的浣熊就能回来。</p>
    </>}
  </main>
}
