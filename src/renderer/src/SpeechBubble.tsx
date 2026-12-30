import { useEffect, useState, type RefObject } from 'react'
import { clipMs } from '../../shared/motions.mts'
import type { Gesture, Speech } from '../../shared/speech.mts'
import { paginate, type Page } from './lines.mts'
import { Charm, type CharmName } from './Charm'

const icons: Partial<Record<Gesture, CharmName>> = {
  dance: 'dance', snack: 'feed', doze: 'sleep', proud: 'wake', surprise: 'wake', rub: 'feed'
}

let pen: CanvasRenderingContext2D | undefined
function measure(letter: string) {
  if (!pen) {
    pen = document.createElement('canvas').getContext('2d')!
    pen.font = 'bold 15px "Microsoft YaHei UI", "PingFang SC", sans-serif'
  }
  return pen.measureText(letter).width
}

export function layoutSpeech(speech: Speech) {
  return paginate(speech, measure)
}

interface Props {
  page: Page
  speechUntil: RefObject<number>
  next?: boolean
  more?: boolean
  waiting?: boolean
  advance?: () => void
}

export function SpeechBubble({ page, speechUntil, next, more, waiting, advance }: Props) {
  const [start] = useState(() => performance.now())
  const [paused, setPaused] = useState(false)
  const [shown, setShown] = useState(0)
  const glyphs = page.rows.flat()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const count = reduced ? glyphs.length : shown
  const letter = glyphs[count]?.text
  const last = glyphs[count - 1]?.text
  const complete = count >= glyphs.length
  const { action, source } = page
  const text = glyphs.map(g => g.text).join('')
  const open = () => window.deskBandit.openChat()

  useEffect(() => {
    if (!letter) return
    const delay = !last ? 55 : /[。！？!?…]/.test(last) ? 210 : /[，、,：；]/.test(last) ? 135 : 65
    const timer = window.setTimeout(() => {
      if (!/[\p{P}\s]/u.test(letter)) speechUntil.current = performance.now() + 155
      setShown(n => n + 1)
    }, delay)
    return () => window.clearTimeout(timer)
  }, [letter, last, count, speechUntil])

  useEffect(() => {
    if (!advance || !complete || waiting || paused) return
    const duration = action === 'greet' ? 2400 : clipMs(action)
    const read = 1500 + glyphs.length * (reduced ? 100 : 40)
    const timer = window.setTimeout(advance, Math.max(read, duration - (performance.now() - start)))
    return () => window.clearTimeout(timer)
  }, [advance, complete, waiting, paused, action, start, glyphs.length, reduced])

  let offset = 0
  const label = next ? '下一句' : more ? '查看完整回复' : '收起台词'
  return <div className="bubble speech" data-hit="" data-expression={action} data-sender={source}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
    <Charm name={icons[action] ?? 'chat'}/>
    <button className="speech-text" title="打开聊天查看全文" onClick={open}>
      <span role="status" aria-label={source ? source + '，' + text : text}>
        {source && <span className="speech-sender" title={source} aria-hidden="true">{source}</span>}
        {page.rows.map((row, i) => <span key={i} className="speech-row" aria-hidden="true">
          {row.map(({ text, style }, j) => <span key={j} className={style} hidden={offset++ >= count}>{text}</span>)}
        </span>)}
      </span>
    </button>
    {advance && !waiting && <button className="speech-step" aria-label={label} title={label}
      onClick={next || !more ? advance : open}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={next ? 'm6 3 5 5-5 5' : more ? 'M3 13 13 3M4 3h9v9' : 'M4 4l8 8m0-8-8 8'}/>
      </svg>
    </button>}
  </div>
}
