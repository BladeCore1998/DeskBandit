export interface RoomInvitation {
  address: string
  code: string
  inviteId?: string
}

export const roomCode = /^[A-Z]{5}$/
export const fixedRoomCode = /^[\w-]{16,128}$/
export const invitationId = /^[\w-]{16}$/
const protocolPrefix = 'deskbandit://join?link='

export function roomEndpoint(address: string) {
  if (typeof address !== 'string' || !address.trim() || address.length > 2048) return
  const base = address.trim()
  // Bare IPs connect to the direct relay. Existing bare domain names keep TLS.
  const direct = /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[\da-f:.]+\])(:\d+)?(\/|$)/i.test(base)
  const url = URL.parse(base.includes('://') ? base : (direct ? 'ws://' : 'wss://') + base)
  if (!url || url.username || url.password || url.href.includes('?') || url.href.includes('#')) return
  if (url.protocol === 'https:') url.protocol = 'wss:'
  if (url.protocol === 'http:') url.protocol = 'ws:'
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') return
  return url.href.replace(/\/+$/, '').replace(/\/ws$/, '') + '/ws'
}

export function invitationLink({ address, code, inviteId }: RoomInvitation) {
  const endpoint = roomEndpoint(address)
  if (!endpoint || !(roomCode.test(code) || (inviteId === undefined && fixedRoomCode.test(code)))) return
  if (inviteId !== undefined && !invitationId.test(inviteId)) return
  return endpoint.replace(/^ws/, 'http').slice(0, -3) + '/invite#' + code + (inviteId ? '.' + inviteId : '')
}

// Only accept the link shape we generate. In particular, links cannot supply
// a model, a nickname, an alternative destination or any extra parameters.
export function parseInvitation(raw: string): RoomInvitation | undefined {
  if (typeof raw !== 'string' || raw.length > 8192) return
  let link = raw.trim()
  if (link.startsWith(protocolPrefix)) {
    try { link = decodeURIComponent(link.slice(protocolPrefix.length)) }
    catch { return }
  }
  const match = /^(https?:\/\/[^\s?#\\]+)\/invite#([\w-]+)(?:\.([\w-]+))?$/.exec(link)
  if (!match) return
  const room = { address: match[1], code: match[2], ...(match[3] && { inviteId: match[3] }) }
  if (invitationLink(room) === link) return room
}

export function invitationFromArgs(args: string[]) {
  const link = args.find(arg => arg.startsWith(protocolPrefix))
  return link ? parseInvitation(link) : undefined
}
