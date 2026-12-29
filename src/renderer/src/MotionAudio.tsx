import { useEffect, useRef, useState, type RefObject } from 'react'
import { isEdgeMotion, isIdleMotion, isTravel, type Motion } from '../../shared/motions.mts'
import { initialState, type PetState } from './behavior.mts'

const volumeKey = 'deskbandit.actionVolume'
const muteKey = 'deskbandit.actionMuted'
const defaultVolume = 60

function savedVolume() {
  const level = Number(localStorage.getItem(volumeKey))
  return Number.isInteger(level) && level > 0 && level <= 100 ? level : defaultVolume
}

function volume() {
  return localStorage.getItem(muteKey) === 'true' ? 0 : savedVolume()
}

export function VolumeControl() {
  const [level, setLevel] = useState(volume)
  function change(value: number) {
    // Keep the last audible level even if the settings window closes while muted.
    if (value) localStorage.setItem(volumeKey, String(value))
    localStorage.setItem(muteKey, String(value === 0))
    setLevel(value)
  }
  return <div className="action-volume">
    <button type="button" aria-label="静音" aria-pressed={level === 0}
      title={level ? '静音' : '恢复声音'} onClick={() => change(level ? 0 : savedVolume())}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3z"/>
        <path d={level ? 'M16 9q3 3 0 6m3-9q6 6 0 12' : 'm16 10 5 5m0-5-5 5'}/>
      </svg>
    </button>
    <label htmlFor="action-volume">动作音量</label>
    <input id="action-volume" type="range" min="0" max="100" value={level}
      onChange={event => change(event.currentTarget.valueAsNumber)}/>
    <output htmlFor="action-volume">{level ? level + '%' : '静音'}</output>
  </div>
}

interface Playback {
  pose: Motion
  state: PetState
  preview?: object
  speech?: object
  count: number
}

// Only the desktop pet owns a player. The album and popup canvases are silent.
export function MotionAudio({ pose, state, preview, speech, count, player }: Playback & { player: RefObject<HTMLAudioElement | null> }) {
  const previous = useRef<Playback | undefined>(undefined)

  useEffect(() => {
    const audio = player.current!
    function adjust() {
      audio.volume = volume() / 100
    }
    function stopWhenHidden() {
      if (document.hidden) audio.pause()
    }
    adjust()
    window.addEventListener('storage', adjust)
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => {
      audio.pause()
      window.removeEventListener('storage', adjust)
      document.removeEventListener('visibilitychange', stopWhenHidden)
    }
  }, [player])

  useEffect(() => {
    const last = previous.current
    previous.current = { pose, state, preview, speech, count }
    // An underlying action can settle while chat or dragging still owns the pose.
    if (pose === last?.pose && preview === last.preview && speech === last.speech && (speech || pose !== state.pose)) return
    const audio = player.current!
    audio.pause()
    if (pose === 'idle' || isEdgeMotion(pose) || (!preview && isIdleMotion(pose)) || document.hidden) return
    // Releasing a drag or stopping a preview only restores the underlying picture.
    if (!preview && !speech && pose !== 'drag' && last?.state === state &&
        (last.preview || last.pose === 'drag' || pose === 'greet')) return

    let sound: string = isTravel(pose) ? 'walk' : pose
    if (pose === 'hug') sound = 'nuzzle'
    if (pose === 'surprise') sound = 'wake'
    if (pose === 'greet' && !speech && state !== initialState) sound = 'wake'
    if (pose === 'happy' && !preview && !speech && state.streak === 2) sound = 'nuzzle'
    audio.src = './sounds/' + sound + '.wav'
    // Both files last exactly one animation cycle. The action timer ends the loop.
    audio.loop = !preview && !speech && count > 1 && (pose === 'snack' || pose === 'dance')
    void audio.play().catch(() => {
      // A rapid new action may interrupt play() before the first sample is ready.
    })
  }, [pose, state, preview, speech, count, player])

  return <audio ref={player}/>
}
