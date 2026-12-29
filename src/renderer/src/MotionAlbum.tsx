import { useEffect, useState } from 'react'
import { clipMs, directions, interactions, motions, rests, type PreviewChoice } from '../../shared/motions.mts'
import type { ChatBridge } from '../../shared/chat.mts'
import { Bandit } from './Bandit'
import './album.css'

const packs = { 日常互动: interactions, 八向闲逛: directions, 贴边休息: rests }

export function MotionAlbum({ chat }: { chat: ChatBridge }) {
  const [playing, setPlaying] = useState<{ motion: PreviewChoice }>()
  const [pack, setPack] = useState<keyof typeof packs>('日常互动')
  const [comparing, setComparing] = useState(false)
  // The pet can end a preview early when it is hidden, dragged or patted.
  useEffect(() => chat.onPreviewChanged(motion => {
    setPlaying(motion === 'idle' ? undefined : { motion })
  }), [chat])
  useEffect(() => {
    if (!comparing) return
    const timer = window.setTimeout(() => setComparing(false), clipMs('walk'))
    return () => window.clearTimeout(timer)
  }, [comparing])
  function play(choice: PreviewChoice) {
    setComparing(false)
    chat.preview(choice)
  }
  const cards = packs[pack]
  return <section className="album" aria-label="动作预览">
    <div className="album-bar">
      <span role="status">{comparing ? '正在对比八个方向' : playing ? '正在演示 · ' + (playing.motion === 'dialogue' ? '小秘密' : motions[playing.motion].label) : '点动作，演给你看'}</span>
      <button className="demo" aria-label="台词演示" onClick={() => play('dialogue')}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path d="M2 2h12v9H7l-4 3v-3H2Z" stroke="currentColor" fill="none" strokeWidth="1.6" strokeLinejoin="round"/>
          <path d="M6 4v5l4-2.5Z" fill="currentColor"/>
        </svg>
        台词演示
      </button>
      <button disabled={!playing && !comparing} onClick={() => play('idle')}>
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor"/></svg>
        停止
      </button>
    </div>
    <div className="album-packs" role="group" aria-label="动作包">
      {(Object.keys(packs) as (keyof typeof packs)[]).map(name =>
        <button key={name} aria-pressed={pack === name} onClick={() => {
          setComparing(false)
          setPack(name)
        }}>{name}</button>)}
    </div>
    <div className="album-scroll">
      <div className={`album-grid${cards === interactions ? '' : cards === directions ? ' direction-pack' : ' rest-pack'}`}>
        {cards === directions && <button className="compare-walks" aria-pressed={comparing} onClick={() => {
          if (playing) chat.preview('idle')
          setComparing(!comparing)
        }}>
          <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
            <circle cx="16" cy="16" r="15" fill="currentColor"/>
            <path d={comparing ? 'M11 11h10v10H11Z' : 'M13 9l10 7-10 7Z'} fill="#fff9ec"/>
          </svg>
          <span>{comparing ? '停止对比' : '八向对比'}</span>
          <small>仅在卡片内</small>
        </button>}
        {cards.map(motion => {
          const active = !comparing && playing?.motion === motion
          const label = motions[motion].label
          return <button className="motion-card" key={motion}
            aria-label={label} aria-pressed={active} onClick={() => play(motion)}>
            <Bandit pose={motion} size={192} still={!active && !comparing} restart={comparing ? directions : active ? playing : undefined} />
            <span>{label}</span>
          </button>
        })}
      </div>
    </div>
  </section>
}
