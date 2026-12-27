// One tick per 40 ms. A poster is a phase within a single motion, not a frame number.
export const frameMs = 40
export const motions = {
  idle:    { label: '待机', frames: 112, poster: 0 },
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

export const album = [
  'dance', 'snack', 'happy', 'rub', 'think', 'giggle',
  'shy', 'proud', 'confirm', 'drag', 'doze', 'sleep'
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
