import { useEffect, useState } from 'react'
import { album, clipMs, motions, type PreviewChoice } from '../../shared/motions.mts'
import { demoLineMs, dialogue } from '../../shared/speech.mts'
import type { ChatBridge } from '../../shared/chat.mts'
import { Bandit } from './Bandit'
import './album.css'

export function MotionAlbum({ chat }: { chat: ChatBridge }) {
  const [playing, setPlaying] = useState<{ motion: PreviewChoice }>()
  useEffect(() => {
    if (!playing) return
    const ms = playing.motion === 'dialogue' ? demoLineMs * dialogue.length : clipMs(playing.motion)
    const timer = window.setTimeout(() => setPlaying(undefined), ms)
    return () => window.clearTimeout(timer)
  }, [playing])
  function play(motion: PreviewChoice) {
    setPlaying(motion === 'idle' ? undefined : { motion })
    chat.preview(motion)
  }
  return <section className="album" aria-label="动作预览">
    <div className="album-bar">
      <span role="status">{playing ? '正在演示 · ' + (playing.motion === 'dialogue' ? '小秘密' : motions[playing.motion].label) : '点动作，演给你看'}</span>
      <button className="demo" aria-label="台词演示" onClick={() => play('dialogue')}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path d="M2 2h12v9H7l-4 3v-3H2Z" stroke="currentColor" fill="none" strokeWidth="1.6" strokeLinejoin="round"/>
          <path d="M6 4v5l4-2.5Z" fill="currentColor"/>
        </svg>
        台词演示
      </button>
      <button disabled={!playing} onClick={() => play('idle')}>
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor"/></svg>
        停止
      </button>
    </div>
    <div className="album-scroll">
      <div className="album-grid">
        {album.map(motion => {
          const active = playing?.motion === motion
          const label = motions[motion].label
          return <button className="motion-card" key={motion}
            aria-label={label} aria-pressed={active} onClick={() => play(motion)}>
            <Bandit pose={motion} size={192} still={!active} restart={active ? playing : undefined} />
            <span>{label}</span>
          </button>
        })}
      </div>
    </div>
  </section>
}
