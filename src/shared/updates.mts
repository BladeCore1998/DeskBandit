export type UpdateCommand = 'status' | 'check' | 'download' | 'cancel' | 'install' | 'auto' | 'manual'
export type UpdatePhase = 'disabled' | 'idle' | 'checking' | 'current' | 'available' | 'planning' |
  'planned' | 'downloading' | 'ready' | 'installing' | 'failed'
export interface UpdateStatus {
  phase: UpdatePhase
  version: string
  automatic: boolean
  next?: string
  notes?: string
  bytes?: number
  done?: number
  full?: boolean
  message?: string
}

export const updateChannels = { command: 'desktop:update', status: 'desktop:update-status' }
