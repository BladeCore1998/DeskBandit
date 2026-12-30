import { gestures, type Gesture } from '../shared/speech.mts'
import { stickers, type AccessEvent, type Member, type ModelStatus, type RoomAccess, type RoomCapabilities, type RoomEntry, type RoomJoin, type RoomPost, type Roster } from '../shared/room.mts'
import { fixedRoomCode, invitationId, roomCode, roomEndpoint } from '../shared/room-invite.mts'
import { InputError } from './agent/input-error.mts'

function validCapacity(capacity: number) {
  return Number.isInteger(capacity) && capacity >= 2 && capacity <= 32
}

// This optional check uses only the validated relay URL, never a room code or model key.
export async function checkRoom(address: string): Promise<RoomCapabilities> {
  const endpoint = roomEndpoint(address)
  if (!endpoint) throw new InputError('请检查服务器地址，例如 http://203.0.113.7:8000。')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const url = endpoint.replace(/^ws/, 'http').replace(/\/ws$/, '/capabilities')
    const res = await fetch(url, { signal: controller.signal, redirect: 'error' })
    if (!res.ok || !res.body) throw new Error()
    let body = ''
    const decoder = new TextDecoder()
    for await (const chunk of res.body) {
      body += decoder.decode(chunk, { stream: true })
      if (body.length > 1024) throw new Error()
    }
    const { capacity, serverAI, dynamicAI } = JSON.parse(body + decoder.decode())
    if (!validCapacity(capacity) || typeof serverAI !== 'boolean') throw new Error()
    return { capacity, serverAI, dynamicAI: dynamicAI === true }
  } catch {
    throw new InputError('检查失败，请核对服务器地址和版本。')
  } finally { clearTimeout(timer) }
}

function name(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{L}\p{N}_·-]{1,16}$/u.test(value)
}

function validText(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 2000 && Array.from(value).length <= 1000
}

function gesture(value: unknown): value is Gesture {
  return typeof value === 'string' && Object.hasOwn(gestures, value)
}

export function checkCode(code: string, optional = false) {
  if (optional && code === '') return
  if (typeof code !== 'string' || !roomCode.test(code)) {
    throw new InputError('邀请码请用 5 位大写英文字母。')
  }
}

export function joinFrame(input: RoomJoin) {
  if (!name(input?.pet) || !name(input.name)) throw new InputError('班迪名字和昵称请用 1～16 个汉字、字母、数字或 _ · -。')
  const endpoint = roomEndpoint(input.address)
  if (!endpoint) throw new InputError('请检查服务器地址，例如 http://203.0.113.7:8000。')
  const { name: user, pet, code, ai, inviteId } = input
  const create = input.create === true
  const fixed = !create && inviteId === undefined && typeof code === 'string' && fixedRoomCode.test(code)
  if (!fixed) checkCode(code, create)
  if (inviteId !== undefined && (create || typeof inviteId !== 'string' || !invitationId.test(inviteId))) {
    throw new InputError('邀请链接无效，请联系房主获取新链接。')
  }
  const serverAI = ai === true && input.serverAI === true
  return { endpoint, hello: { type: create ? 'create' : 'join', name: user, pet, ai: ai === true,
    ...(code && { code }), ...(inviteId && { inviteId }), ...(serverAI && { serverAI }) } }
}

// Rebuild all outgoing frames: neither the panel nor our model can choose a sender.
export function checkPost(post: RoomPost): RoomPost {
  if (post?.type === 'chat' && validText(post.text) && typeof post.ask === 'boolean' &&
      (post.target === undefined || (post.ask && positive(post.target)))) {
    return { type: 'chat', text: post.text.trim(), ask: post.ask, ...(post.target && { target: post.target }) }
  }
  if (post?.type === 'action' && gesture(post.action)) return { type: 'action', action: post.action }
  if (post?.type === 'sticker' && Number.isInteger(post.sticker) && Object.hasOwn(stickers, post.sticker)) {
    return { type: 'sticker', sticker: post.sticker }
  }
  throw new InputError('请发送 1～1000 个字符、表情或动作。')
}

function member(value: Member): Member {
  if (!positive(value?.id) || !name(value.name) || !name(value.pet) || typeof value.ai !== 'boolean') {
    throw new Error('Invalid member')
  }
  if (value.serverAI !== undefined && (typeof value.serverAI !== 'boolean' || (value.serverAI && !value.ai))) {
    throw new Error('Invalid model source')
  }
  return { id: value.id, name: value.name, pet: value.pet, ai: value.ai, serverAI: !!value.serverAI }
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function readAccess(access: RoomAccess, members: Member[]): RoomAccess {
  if (typeof access?.code !== 'string' || !roomCode.test(access.code) ||
      typeof access.inviteId !== 'string' || !invitationId.test(access.inviteId) ||
      (access.roomId !== undefined && (typeof access.roomId !== 'string' || !invitationId.test(access.roomId))) ||
      !members.some(m => m.id === access.owner)) throw new Error('Invalid room access')
  return { code: access.code, inviteId: access.inviteId, owner: access.owner,
    ...(access.roomId && { roomId: access.roomId }) }
}

export function readFrame(data: unknown, roster?: Roster): Roster | RoomEntry | ModelStatus | AccessEvent {
  if (typeof data !== 'string' || data.length > 8192) throw new Error('Invalid frame')
  const value = JSON.parse(data)
  const { type, pair, id, sender, self } = value
  if (!positive(pair)) throw new Error('Invalid pair')
  if (type === 'room') {
    const capacity = value.capacity ?? 2
    if (!validCapacity(capacity) || !Array.isArray(value.members) ||
        value.members.length < 1 || value.members.length > capacity) throw new Error('Invalid roster')
    const members: Member[] = value.members.map(member)
    if (new Set(members.map(m => m.id)).size !== members.length || !members.some(m => m.id === self) ||
        members.some(m => m.id > capacity)) {
      throw new Error('Invalid seat')
    }
    const access = value.access === undefined ? undefined : readAccess(value.access, members)
    if (roster && (!!access !== !!roster.access || access?.roomId !== roster.access?.roomId)) {
      throw new Error('Unexpected room identity')
    }
    return { type, pair, self, members, capacity, ...(access && { access }) }
  }
  if (!roster || roster.pair !== pair) throw new Error('Unexpected roster')
  if (type === 'access' && roster.access) {
    const access = readAccess(value.access, roster.members)
    if (access.owner !== roster.access.owner || access.roomId !== roster.access.roomId) throw new Error('Unexpected room')
    return { type, pair, access }
  }
  if (type === 'code-error' && ['taken', 'owner', 'stale'].includes(value.reason)) {
    return { type, pair, reason: value.reason }
  }
  if (roster.members.length < 2 ||
      !roster.members.some(m => m.id === sender)) throw new Error('Unexpected entry')
  if (type === 'model' && roster.members.some(m => m.id === sender && m.serverAI) &&
      ['thinking', 'idle', 'limited', 'failed'].includes(value.status)) {
    return { type, pair, sender, status: value.status }
  }
  if (!positive(id)) throw new Error('Invalid message ID')
  if (type === 'chat' && value.target !== undefined &&
      !roster.members.some(m => m.id === value.target && m.ai)) throw new Error('Invalid invitation')
  if (type === 'ai' && gesture(value.action) && validText(value.text) && positive(value.replyTo) &&
      roster.members.some(m => m.id === sender && m.ai)) {
    return { type, pair, id, sender, action: value.action, text: value.text, replyTo: value.replyTo }
  }
  return { pair, id, sender, ...checkPost(value) }
}
