const profileKey = 'deskbandit.room'
export const defaultRoomAddress = '62.234.119.245:8036'

export type RoomMode = 'off' | 'local' | 'server'

interface RoomProfile {
  name: string
  pet: string
  address: string
  lastRoom?: string
  mode?: RoomMode
}

export function loadRoomProfile(): RoomProfile {
  try {
    const { name, pet, address, lastRoom, mode } = JSON.parse(localStorage.getItem(profileKey) ?? '{}')
    if (typeof name === 'string' && typeof pet === 'string') {
      const savedAddress = typeof address === 'string' ? address.trim() : ''
      return { name, pet, address: savedAddress || defaultRoomAddress, lastRoom, mode }
    }
  } catch { /* An unreadable profile should never prevent joining. */ }
  return { name: '', pet: '', address: defaultRoomAddress }
}

// Remember which invitation the user accepted without persisting its bearer code.
export async function roomFingerprint(link: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(link))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function saveRoomProfile({ name, pet, address }: RoomProfile, mode: RoomMode, lastRoom: string) {
  localStorage.setItem(profileKey, JSON.stringify({ name, pet, address, lastRoom, mode }))
}
