import type { Connection } from '../shared/chat.mts'
import type { Voice } from '../shared/companion.mts'
import type { RoomEvent, RoomJoin, RoomPost, Roster } from '../shared/room.mts'
import { InputError } from './agent/input-error.mts'
import { RoomReply, type Generate } from './agent/room-reply.mts'
import { checkCode, checkPost, joinFrame, readFrame } from './room-protocol.mts'
import { fixedRoomCode, invitationLink } from '../shared/room-invite.mts'
import { roomScope, type RoomHistory } from './room-history.mts'

const closeMessages: Record<number, string> = {
  4400: '消息格式有误，请检查两端的版本。',
  4403: '房间已解散或邀请码已失效，请向房主索取新链接。',
  4408: '加入超时，请重新连接。',
  4409: '房间已满，请等有人退出后再加入。',
  4410: '房间里已有相同的昵称或班迪名，请换一个。',
  4411: '这个房间没有启用房间模型，请选「本机模型」或「仅陪伴」。',
  4412: '已达到服务器的动态房间上限，请稍后再试。',
  4413: '这个邀请码已被使用，请换一个，或留空自动生成。',
  4429: '发得太快了，稍等片刻再连接。'
}

export class RoomClient {
  private socket?: WebSocket
  private timer?: NodeJS.Timeout
  private roster?: Roster
  private link?: string
  private reply?: RoomReply
  private active?: AbortController
  private queued?: number
  private notify: (event: RoomEvent, roster?: Roster) => void
  private generate: Generate

  constructor(generate: Generate, notify: RoomClient['notify']) {
    this.generate = generate
    this.notify = notify
  }

  join(input: RoomJoin, connection: Connection | undefined, voice: Voice, history?: RoomHistory) {
    const { endpoint, hello } = joinFrame(input)
    const localAI = hello.ai && !hello.serverAI
    if (localAI && !connection) throw new InputError('请先设置本机模型，或选择其他陪伴方式。')
    this.leave()
    let socket: WebSocket
    try { socket = new WebSocket(endpoint) }
    catch { throw new InputError('无法连接，请检查服务器地址。') }
    this.socket = socket
    this.link = undefined
    let lastId = 0
    let scope: ReturnType<typeof roomScope> | undefined
    const fail = (message: string) => {
      if (this.socket !== socket) return
      this.leave()
      this.notify({ type: 'closed', message })
    }
    this.timer = setTimeout(() => fail('连接超时，请检查服务器地址。'), 12000)
    socket.onopen = () => {
      if (this.socket === socket) socket.send(JSON.stringify(hello.serverAI ? { ...hello, voice } : hello))
    }
    socket.onclose = event => fail(closeMessages[event.code] ?? '连接已断开，请重新加入。')
    socket.onerror = () => fail('无法连接，请检查服务器地址、端口和网络。')
    socket.onmessage = event => {
      if (this.socket !== socket) return
      try {
        const frame = readFrame(event.data, this.roster)
        if (frame.type === 'room') {
          if (this.roster && frame.pair <= this.roster.pair) return fail('房间状态已过期，请重新加入。')
          if (!this.roster && ((!frame.access && !fixedRoomCode.test(input.code)) ||
              (input.inviteId && frame.access?.inviteId !== input.inviteId) ||
              (frame.access && input.code && frame.access.code !== input.code))) {
            return fail('房间信息不匹配，请检查邀请链接和服务端版本。')
          }
          this.link = invitationLink(frame.access ? { ...frame.access, address: input.address } : input)
          const self = frame.members.find(m => m.id === frame.self)!
          if (self.name !== hello.name || self.pet !== hello.pet || self.ai !== hello.ai ||
              !!self.serverAI !== !!hello.serverAI) {
            return fail('服务器返回的成员信息不匹配。')
          }
          clearTimeout(this.timer)
          this.stopReply()
          this.roster = frame
          if (frame.members.length >= 2 && localAI && connection) {
            this.reply = new RoomReply(frame, connection, voice, this.generate)
          }
        } else if (frame.type === 'access') {
          this.roster = { ...this.roster!, access: frame.access }
          this.link = invitationLink({ ...frame.access, address: input.address })
        } else if (frame.type !== 'model' && frame.type !== 'code-error') {
          if (frame.id <= lastId) return
          lastId = frame.id
          this.reply?.record(frame)
        }
        this.notify(frame, this.roster)
        // Only accepted, ordered broadcasts enter the archive. Restored lines go
        // straight to the panel, never through the relay or a model's context.
        if (history && this.roster) {
          try {
            if (frame.type === 'room' && !scope) {
              scope = roomScope(endpoint, input.code, frame.access)
              const { entries } = history.page(scope.key)
              if (entries.length) this.notify({ type: 'history', entries })
            } else if (scope && frame.type === 'access' && !frame.access.roomId) {
              const previous = scope
              scope = roomScope(endpoint, input.code, frame.access)
              history.rotate(previous, scope)
            } else if (scope && 'id' in frame) {
              history.append(scope, frame, this.roster)
            }
          } catch {
            this.notify({ type: 'notice', message: '无法读写本机群聊记录，请检查存储空间。仍可继续聊天。' })
          }
        }
        if (frame.type === 'chat' && frame.ask && this.reply &&
            (frame.target === undefined || frame.target === this.roster?.self)) void this.answer(frame.id)
      } catch { fail('无法识别服务器消息，请检查版本。') }
    }
  }

  get connected() {
    return !!this.roster
  }

  get inviteLink() {
    if (!this.roster || !this.link) throw new InputError('请先加入房间。')
    return this.link
  }

  get inviteCode() {
    if (!this.roster?.access) throw new InputError('当前房间没有动态邀请码。')
    return this.roster.access.code
  }

  rotateCode(pair: number, code: string) {
    const { roster, socket } = this
    if (!roster || roster.pair !== pair || !socket || socket.readyState !== WebSocket.OPEN ||
        roster.access?.owner !== roster.self) throw new InputError('只有当前房主可以更换邀请码。')
    checkCode(code, true)
    socket.send(JSON.stringify({ type: 'rotate', pair, ...(code && { code }) }))
  }

  post(pair: number, post: RoomPost) {
    const { socket, roster } = this
    if (!socket || socket.readyState !== WebSocket.OPEN || !roster || roster.members.length < 2 || pair !== roster.pair) {
      throw new InputError('成员已变化，请确认房间至少有两人后重试。')
    }
    if (post?.type === 'chat' && post.target !== undefined && !roster.members.some(m => m.id === post.target && m.ai)) {
      throw new InputError('这只班迪当前不能回答。')
    }
    socket.send(JSON.stringify({ pair, ...checkPost(post) }))
  }

  private async answer(replyTo: number) {
    const { reply, roster, socket } = this
    if (!reply || !roster || !socket) return
    // One worker per client. Coalesce rapid invitations into the newest
    // question, with the preceding messages still in its room context.
    if (this.active) {
      this.queued = replyTo
      return
    }
    const request = new AbortController()
    this.active = request
    this.notify({ type: 'thinking', busy: true })
    try {
      const post = await reply.answer(request.signal, replyTo)
      if (request.signal.aborted || socket.readyState !== WebSocket.OPEN) return
      socket.send(JSON.stringify({ ...post, pair: roster.pair, replyTo }))
    } catch {
      if (!request.signal.aborted) this.notify({ type: 'notice', message: '班迪没能回答，请检查本机模型设置。' })
    } finally {
      if (this.active === request) {
        this.active = undefined
        const next = this.queued
        this.queued = undefined
        if (next) void this.answer(next)
        else this.notify({ type: 'thinking', busy: false })
      }
    }
  }

  private stopReply() {
    this.active?.abort()
    this.active = this.queued = this.reply = undefined
  }

  leave() {
    clearTimeout(this.timer)
    this.stopReply()
    const socket = this.socket
    this.socket = this.roster = this.link = undefined
    socket?.close()
  }
}
