import { useLayoutEffect, useRef, type RefObject } from 'react'
import { clipMs, frameMs, type Motion } from '../../shared/motions.mts'
import { posterPose, sampleMotion, type Pose } from './pose.mts'
import { paintBandit } from './paintBandit'

interface Props {
  pose: Motion
  still?: boolean
  restart?: object
  size?: number
  movement?: RefObject<{ speed: number; at: number }>
  speechUntil?: RefObject<number>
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

export function Bandit({ pose, restart, still = false, size = 488, movement, speechUntil }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const displayed = useRef<Pose | undefined>(undefined)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d', { willReadFrequently: !!movement })!
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    // Repeated pats, previews and a drag can interrupt even a half-finished
    // transition. Reuse the actual joints from the last painted frame.
    const from = displayed.current
    let resting: Pose | undefined
    let id = 0
    let last = -1
    let lean = 0
    function draw(now: number) {
      const elapsed = Math.max(0, now - start)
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
          : sampleMotion(pose, elapsed, reduce.matches ? undefined : from, lean, pulse)
        paintBandit(ctx, frame, size)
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
      cancelAnimationFrame(id)
      reduce.removeEventListener('change', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [pose, restart, still, size, movement, speechUntil])

  return <canvas ref={ref} aria-hidden="true" className="bandit" data-motion={pose}
    width={size} height={size}/>
}
