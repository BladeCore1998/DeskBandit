import { bandit, type PetAction, type PetActivity } from '../../shared/bandit.mts'
import { clipMs, type IdleMotion, type Motion, type Preview } from '../../shared/motions.mts'
import type { Voice } from '../../shared/companion.mts'
import type { Gesture } from '../../shared/speech.mts'

export type Pose = 'greet' | 'idle' | 'happy' | 'snack' | 'sleep' | 'dance' | 'giggle'
export interface PetState {
  pose: Pose
  message: string
  pats: number
  streak?: number
}

export const initialState: PetState = {
  pose: 'greet',
  message: `嗨，我是${bandit.nameZh}！`,
  pats: 0
}

export const wanderKey = 'deskbandit.wander'
export function wanderEnabled() {
  return localStorage.getItem(wanderKey) !== 'false'
}

// Alternate exploring with short breaks. Edge rests are triggered on arrival.
const wandering = ['diagonal', 'walk', 'climb'] as const
const stationary = ['stretch', 'wash'] as const
export function idleGesture(index: number, wander: boolean): IdleMotion {
  const rotation = wander && index % 2 === 0 ? wandering : stationary
  return rotation[Math.floor(wander ? index / 2 : index) % rotation.length]
}

const lines = {
  playful: {
    pats: ['再摸一下嘛！', '尾巴也给你摸。', '嘿嘿，喜欢你！', '嘘，我在偷懒。'],
    feed: '咔嚓！还有吗？', wake: '睡饱啦！', dance: '跟得上我的爪子吗？'
  },
  gentle: {
    pats: ['手心暖暖的。', '我也蹭蹭你。', '陪你歇一会儿。'],
    feed: '给你留了半块。', wake: '嗯，我在呢。', dance: '陪我一起晃一晃？'
  },
  focused: {
    pats: ['收到！', '歇一下也好。', '一起加油。'],
    feed: '能量补满！', wake: '准备好了。', dance: '一二，一二！'
  }
}

export const duration: Record<Pose, number | null> = {
  greet: clipMs('greet'), idle: null, happy: clipMs('happy'), snack: clipMs('snack'),
  dance: clipMs('dance'), sleep: null, giggle: clipMs('giggle')
}

// Counts represent full clips for food and dancing, and minutes for a timed nap.
export function actionDuration(pose: Pose, count: number) {
  if (pose === 'sleep') return count ? count * 60000 : null
  if (pose === 'dance' || pose === 'snack') return clipMs(pose) * (count || 1)
  return duration[pose]
}

export function reactTo(state: PetState, event: PetAction | 'settle' | { action: PetAction; voice: Voice }): PetState {
  const action = typeof event === 'string' ? event : event.action
  const voice = typeof event === 'string' ? 'playful' : event.voice
  const line = lines[voice]
  switch (action) {
    case 'pet': {
      if (state.pose === 'sleep') return reactTo(state, { action: 'wake', voice })
      const streak = state.pose === 'happy' ? (state.streak ?? 0) + 1 : 1
      return {
        pose: streak === 3 ? 'giggle' : 'happy',
        streak,
        message: line.pats[state.pats % line.pats.length],
        pats: state.pats + 1
      }
    }
    case 'feed':
      return { ...state, pose: 'snack', message: line.feed }
    case 'dance':
      return { ...state, pose: 'dance', message: line.dance }
    case 'sleep':
      return { ...state, pose: 'sleep', message: '' }
    case 'wake':
      return { ...state, pose: 'greet', message: line.wake }
    case 'settle':
      return state.pose === 'sleep' ? state : { ...state, pose: 'idle', message: '' }
  }
}

const feedback: Record<PetActivity, { motion: Motion; message: string }> = {
  idle: { motion: 'idle', message: '' },
  thinking: { motion: 'think', message: '让我想想…' },
  replying: { motion: 'reply', message: '正在回你…' },
  done: { motion: 'proud', message: '回信写好啦！' },
  noted: { motion: 'proud', message: '记在小本子里啦！' },
  error: { motion: 'shy', message: '这次没回上话…' }
}

// A preview temporarily takes over the pose without recording an interaction.
export function presentation(state: PetState, dragging: boolean, preview: Preview | undefined,
  activity: PetActivity, confirming: boolean, gesture?: Gesture): { motion: Motion; message: string; speaking?: boolean } {
  if (dragging) return { motion: 'drag', message: '' }
  if (preview) return { motion: preview, message: '' }
  if (state.pose === 'idle' || state.pose === 'greet') {
    if (gesture && !confirming) return { motion: gesture, message: '', speaking: true }
    if (activity === 'thinking' || activity === 'replying') return feedback[activity]
    if (confirming) return { motion: 'confirm', message: '等你点个头。' }
    if (activity !== 'idle') return feedback[activity]
  }
  return { motion: state.pose, message: state.message }
}
