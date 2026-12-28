// One tick per 40 ms. A poster is a phase within a single motion, not a frame number.
export const frameMs = 40
// Manual idle previews follow the sound clock, with a bounded wait for audio startup.
export const previewAudioWaitMs = 250
// The first and last steps cover half a stride, starting and ending feet together.
export const walk = { lead: 12, steps: 8, stepFrames: 9, turn: 16, distance: 140 }
const legFrames = walk.steps * walk.stepFrames
const walkFrames = 2 * (walk.lead + legFrames) + walk.turn

// Both the desktop window and the planted paw follow this same 25 Hz clock.
export function walkAt(frame: number) {
  const returning = frame >= walkFrames / 2
  const start = walk.lead + (returning ? legFrames + walk.turn : 0)
  const time = Math.max(0, Math.min(walk.steps, (frame - start) / walk.stepFrames))
  const step = Math.min(walk.steps - 1, Math.floor(time))
  const phase = time - step
  // Keep both soles on the desk for one frame around the weight transfer.
  const airborne = Math.max(0, Math.min(1, (phase * walk.stepFrames - 0.5) / (walk.stepFrames - 1)))
  const from = Math.max(0, step - 1)
  const to = Math.min(walk.steps - 1, step + 1)
  const swing = from + (to - from) * airborne ** 2 * (3 - 2 * airborne)
  // Ease into and out of each leg. Carry momentum across the middle steps
  // while each paw independently eases into its contact.
  const center = step === 0 ? phase ** 2 / 2
    : step === walk.steps - 1 ? step - (1 - phase) ** 2 / 2
    : step - 0.5 + phase
  const fraction = center / (walk.steps - 1)
  return { returning, step, phase, airborne, swing, center, offset: returning ? 1 - fraction : fraction }
}

export const motions = {
  idle:    { label: '待机', frames: 112, poster: 0 },
  walk:    { label: '左右踱步', frames: walkFrames, poster: 0.34 },
  stretch: { label: '伸懒腰', frames: 95, poster: 0.47 },
  wash:    { label: '洗洗脸', frames: 90, poster: 0.43 },
  rub:     { label: '搓搓手', frames: 54, poster: 0.43 },
  think:   { label: '思考', frames: 72, poster: 0.42 },
  giggle:  { label: '偷笑', frames: 46, poster: 0.52 },
  shy:     { label: '心虚', frames: 58, poster: 0.31 },
  hug:     { label: '抱一抱', frames: 81, poster: 0.58 },
  surprise: { label: '惊喜', frames: 57, poster: 0.38 },
  doze:    { label: '打瞌睡', frames: 75, poster: 0.63 },
  dance:   { label: '摆爪舞', frames: 125, poster: 0 },
  happy:   { label: '摸摸头', frames: 48, poster: 0.54 },
  snack:   { label: '吃干脆面', frames: 40, poster: 0.29 },
  drag:    { label: '被拎起', frames: 25, poster: 0.27 },
  proud:   { label: '得意', frames: 50, poster: 0.49 },
  confirm: { label: '等你确认', frames: 90, poster: 0.66 },
  sleep:   { label: '蜷睡', frames: 86, poster: 0.4 },
  greet:   { label: '打招呼', frames: 150, poster: 0.12 },
  reply:   { label: '说话', frames: 50, poster: 0.32 }
} as const
export type Motion = keyof typeof motions

export const idleMotions = ['walk', 'stretch', 'wash'] as const satisfies readonly Motion[]
export type IdleMotion = typeof idleMotions[number]
export function isIdleMotion(motion: Motion): motion is IdleMotion {
  return idleMotions.some(name => name === motion)
}

export const album = [
  'dance', 'snack', 'happy', 'rub', 'think', 'giggle',
  'shy', 'proud', 'confirm', 'drag', 'doze', 'sleep',
  ...idleMotions
] as const satisfies readonly Motion[]
export type Preview = typeof album[number] | 'idle'
export type PreviewChoice = Preview | 'dialogue'

export function isPreview(value: unknown): value is Preview {
  return value === 'idle' || album.some(name => name === value)
}

export function clipMs(motion: Motion) {
  return motions[motion].frames * frameMs
}

export function phaseAt(motion: Motion, elapsedMs: number) {
  // Four 1.25 s phrases share a 125-frame clock. Avoid rounding each to 31 frames.
  const frame = Math.floor(Math.max(0, elapsedMs) / frameMs)
  const count = motions[motion].frames
  return (frame * (motion === 'dance' ? 4 : 1) % count) / count
}
