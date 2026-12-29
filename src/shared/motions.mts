// One tick per 40 ms. A poster is a phase within a single motion, not a frame number.
export const frameMs = 40
// Manual idle previews follow the sound clock, with a bounded wait for audio startup.
export const previewAudioWaitMs = 250
// The first and last steps cover half a stride, starting and ending feet together.
export const walk = { lead: 12, steps: 8, stepFrames: 9, pause: 16, distance: 280, climbDistance: 168 }
const legFrames = walk.steps * walk.stepFrames
const walkFrames = 2 * (walk.lead + legFrames) + walk.pause

// Both the desktop window and the planted paw follow this same 25 Hz clock.
export function walkAt(frame: number) {
  // The two eight-step phrases share the footstep track. Pause to look
  // around halfway, then keep going in the same direction.
  const leg = frame >= walkFrames / 2 ? 1 : 0
  const start = walk.lead + leg * (legFrames + walk.pause)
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
  return { step, phase, airborne, swing, center, offset: (leg + fraction) / 2 }
}

// Compass order is also the reading order in the album. The poster,
// thumbnail and desktop all use the same signed direction.
const compass = {
  scrambleLeft:  { label: '左上攀跃', x: -1, y: -1, frames: walkFrames, poster: 30 / walkFrames },
  climbUp:       { label: '向上攀爬', x:  0, y: -1, frames: walkFrames, poster: 21 / walkFrames },
  scrambleRight: { label: '右上攀跃', x:  1, y: -1, frames: walkFrames, poster: 30 / walkFrames },
  walkLeft:      { label: '向左漫步', x: -1, y:  0, frames: walkFrames, poster: 24 / walkFrames },
  walkRight:     { label: '向右漫步', x:  1, y:  0, frames: walkFrames, poster: 24 / walkFrames },
  skipLeft:      { label: '左下小跑', x: -1, y:  1, frames: walkFrames, poster: 23 / walkFrames },
  stepDown:      { label: '向下探步', x:  0, y:  1, frames: walkFrames, poster: 32 / walkFrames },
  skipRight:     { label: '右下小跑', x:  1, y:  1, frames: walkFrames, poster: 23 / walkFrames }
} as const
export const directions = Object.keys(compass) as (keyof typeof compass)[]

export const motions = {
  idle:    { label: '待机', frames: 112, poster: 0 },
  walk:    { label: '左右漫步', frames: walkFrames, poster: 0.34 },
  climb:   { label: '上下攀爬', frames: walkFrames, poster: 0.29 },
  diagonal: { label: '斜向小跑', frames: walkFrames, poster: 0.276 },
  ...compass,
  clingLeft:  { label: '左边探头', frames: 200, poster: 0.28 },
  hang:       { label: '挂着晃脚', frames: 200, poster: 0.37 },
  clingRight: { label: '右边探头', frames: 200, poster: 0.28 },
  peek:    { label: '底边偷看', frames: 200, poster: 0.64 },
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

export const travelMotions = ['walk', 'climb', 'diagonal', ...directions] as const
export type TravelMotion = typeof travelMotions[number]
export type Travel = { dx: number; dy: number }
export function isTravel(value: unknown): value is TravelMotion {
  return travelMotions.some(name => name === value)
}

export function travelVector(mode: TravelMotion): Travel {
  const spec = motions[mode]
  const x = 'x' in spec ? spec.x : mode === 'climb' ? 0 : -1
  const y = 'y' in spec ? spec.y : mode === 'walk' ? 0 : -1
  const distance = y ? walk.climbDistance : walk.distance
  return { dx: x * distance, dy: y * distance }
}

export const edgeMotions = ['clingLeft', 'hang', 'clingRight', 'peek'] as const
export type EdgeMotion = typeof edgeMotions[number]
export function isEdgeMotion(motion: Motion): motion is EdgeMotion {
  return edgeMotions.some(name => name === motion)
}

export const rests = ['clingLeft', 'hang', 'clingRight', 'stretch', 'peek', 'wash'] as const
export const idleMotions = [...travelMotions, ...rests] as const satisfies readonly Motion[]
export type IdleMotion = typeof idleMotions[number]
export function isIdleMotion(motion: Motion): motion is IdleMotion {
  return idleMotions.some(name => name === motion)
}

export const interactions = [
  'dance', 'snack', 'happy', 'rub', 'think', 'giggle',
  'shy', 'proud', 'confirm', 'drag', 'doze', 'sleep'
] as const satisfies readonly Motion[]
export const album = [...interactions, ...idleMotions] as const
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
