import { useLayoutEffect, useRef, type RefObject } from 'react'
import { clipMs, frameMs, isIdleMotion, isTravel, previewAudioWaitMs, travelVector, walkAt, type Motion } from '../../shared/motions.mts'
import { petWidth, posterPose, sampleMotion, type Pose } from './pose.mts'
import { paintBandit } from './paintBandit'

interface Props {
  pose: Motion
  still?: boolean
  restart?: object
  size?: number
  movement?: RefObject<{ speed: number; at: number }>
  speechUntil?: RefObject<number>
  previewAudio?: RefObject<HTMLAudioElement | null>
}

export function hitBandit(canvas: HTMLCanvasElement, x: number, y: number) {
  const rect = canvas.getBoundingClientRect()
  const px = Math.floor((x - rect.x) * canvas.width / rect.width)
  const py = Math.floor((y - rect.y) * canvas.height / rect.height)
  if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return false
  // Shadows and transparent areas must not capture desktop clicks.
  const ctx = canvas.getContext('2d')
  return !!ctx && ctx.getImageData(px, py, 1, 1).data[3] > 96
}

export function Bandit({ pose, restart, still = false, size = 488, movement, speechUntil, previewAudio }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const displayed = useRef<Pose | undefined>(undefined)
  const idleOffset = useRef(0)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d', { willReadFrequently: !!movement })!
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    // Repeated pats, previews and a drag can interrupt even a half-finished
    // transition. Reuse the actual joints from the last painted frame.
    const from = displayed.current
    const walking = isTravel(pose) && !still
    const lastFrame = isIdleMotion(pose) ? clipMs(pose) - frameMs : Infinity
    // Only the desktop instance may move a window. The album takes a shorter
    // walk entirely inside its card, using the same gait and contact timing.
    const desktop = walking && movement ? window.deskBandit : undefined
    const thumbnail = walking && !desktop && isTravel(pose) ? travelVector(pose) : undefined
    const timing = { travel: thumbnail, idleOffset: idleOffset.current }
    if (desktop && isTravel(pose)) void desktop.beginWalk(pose).then(value => { timing.travel = value })
    let resting: Pose | undefined
    let id = 0
    let last = -1
    let lean = 0
    function draw(now: number) {
      const wall = Math.max(0, now - start)
      const audio = previewAudio?.current
      // Account for audio device startup before the first footfall. The window
      // and canvas always consume the same tick, even when audio is unavailable.
      const clock = audio ? Math.max(wall - previewAudioWaitMs, audio.currentTime * 1000) : wall
      const elapsed = desktop && !timing.travel ? 0 : Math.min(wall, clock, lastFrame)
      const tick = Math.floor(elapsed / frameMs)
      // Keep manual playback available even when Windows turns off ambient motion.
      const fixed = still || (reduce.matches && (!!speechUntil || (pose !== 'dance' && !restart)))
      if (last !== tick || fixed) {
        last = tick
        if (pose === 'drag' && movement) {
          const { speed, at } = movement.current
          const target = (now - at < 100) ? Math.max(-7, Math.min(7, speed * 6)) : 0
          lean += (target - lean) * 0.36
        }
        ctx.clearRect(0, 0, size, size)
        const pulse = speechUntil && (speechUntil.current - now) / 90
        // A held bubble or a slow stream shouldn't repeat the same bite,
        // dance or embrace. Finish the gesture once and settle into a breath.
        const restMs = elapsed - clipMs(pose)
        if (speechUntil && restMs >= 0) resting ??= displayed.current
        const frame = fixed ? posterPose(pose) : resting ? sampleMotion('idle', restMs, resting, 0, pulse)
          : sampleMotion(pose, elapsed, reduce.matches ? undefined : from, lean, pulse, timing)
        // The window can only move by whole DIPs. Paint the fractional
        // remainder so the planted paw stays still even on shorter walks.
        const fraction = walking ? walkAt(tick).offset : 0
        const remainder = (distance: number) => (distance * fraction - Math.round(distance * fraction)) * size / petWidth
        paintBandit(ctx, frame, size, desktop ? remainder(timing.travel?.dx ?? 0) : 0,
          desktop ? remainder(timing.travel?.dy ?? 0) : 0, !movement)
        if (movement) {
          // Align the clipped canvas with the work-area boundary, including
          // the normal 5px overlap at the bottom of the desktop stage.
          const x = frame.cling * (window.innerWidth - petWidth) / 2
          const y = -frame.peek * 5 - frame.hang * (window.innerHeight - petWidth + 5)
          canvas.style.transform = x || y ? `translate(${x}px, ${y}px)` : ''
        }
        if (walking && !fixed && !document.hidden) {
          if (desktop) desktop.walk(tick)
          else if (thumbnail) {
            const progress = (fraction - 0.5) * (thumbnail.dy ? 12 : 32)
            const x = Math.sign(thumbnail.dx) * progress, y = Math.sign(thumbnail.dy) * progress
            canvas.style.transform = `translate(${x}%, ${y}%)`
          }
        }
        displayed.current = fixed ? undefined : frame
      }
      if (!fixed && !document.hidden) id = requestAnimationFrame(draw)
    }
    function refresh() {
      cancelAnimationFrame(id)
      last = -1
      draw(performance.now())
    }
    refresh()
    if (still) return
    reduce.addEventListener('change', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      // Resume the long, twelve-breath idle sequence after shorter gestures.
      if (pose === 'idle') idleOffset.current += (last + 1) * frameMs
      if (desktop) desktop.walk(null)
      if (walking || movement) canvas.style.transform = ''
      cancelAnimationFrame(id)
      reduce.removeEventListener('change', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [pose, restart, still, size, movement, speechUntil])

  return <canvas ref={ref} aria-hidden="true" className="bandit" data-motion={pose}
    width={size} height={size}/>
}
