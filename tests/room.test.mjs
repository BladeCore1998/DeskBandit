import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Chat } from '../src/main/agent/chat.mts'
import { roomScope } from '../src/main/room-history.mts'
import { checkPost, joinFrame, readFrame } from '../src/main/room-protocol.mts'
import { RoomClient } from '../src/main/room.mts'
import { RoomSpeech } from '../src/main/agent/room-speech.mts'
import { paginate } from '../src/renderer/src/lines.mts'
import { invitationFromArgs, invitationLink, parseInvitation, roomEndpoint } from '../src/shared/room-invite.mts'

const profile = { name: '小松', pet: '栗子', ai: true, address: 'chat.example.com', code: 'test-only-12345678' }
const alice = { id: 1, name: profile.name, pet: profile.pet, ai: true }
const bob = { id: 2, name: '小杨', pet: '团子', ai: true }
const room = { type: 'room', pair: 2, self: 1, members: [alice, bob] }
const model = { key: 'secret-model-key', baseURL: 'https://ai.example.com', model: 'test', sharePet: true }

test('each desktop gesture keeps its roster name when different senders queue up', () => {
  const desktop = new RoomSpeech(room)
  const sticker = desktop.receive({ type: 'sticker', sender: 1, sticker: 12, name: '冒充' })
  const action = desktop.receive({ type: 'action', sender: 2, action: 'dance', name: '冒充' })
  const pages = [sticker, action].flatMap(speech => paginate(speech, () => 15).pages)
  assert.deepEqual(pages.map(({ source, action }) => [source, action]), [
    ['小松（我）', 'hug'], ['来自 小杨', 'dance']
  ])
  assert.equal(desktop.receive({ type: 'action', sender: 999, action: 'hug' }), undefined)
  assert.equal(desktop.receive({ type: 'chat', sender: 2, text: '普通聊天', ask: false }), undefined)
})

test('an AI gesture credits the original invitation, never the last speaker or a previous roster', () => {
  const desktop = new RoomSpeech(room)
  const chat = { type: 'chat', sender: 2, text: '请你跳舞', ask: true, id: 11 }
  const answer = { type: 'ai', sender: 1, replyTo: 11, action: 'dance', text: '来啦！'.repeat(10) }
  assert.equal(desktop.receive(chat), undefined)
  desktop.receive({ ...chat, sender: 1, id: 12 })
  assert.equal(desktop.receive({ ...answer, sender: 2 }), undefined)
  const speech = desktop.receive(answer)
  const pages = paginate(speech, () => 15).pages
  assert.ok(pages.length > 1 && pages.every(page => page.source === '回应 小杨'))
  assert.ok(!JSON.stringify(speech).includes(chat.text))
  assert.equal(desktop.receive({ ...answer, replyTo: 12 }).source, '回应 小松')
  const replacement = new RoomSpeech({ ...room, pair: 3, members: [alice, { ...bob, name: '小夏' }] })
  assert.equal(replacement.receive(answer).source, undefined)
})

test('invitations keep the code in the fragment and preserve the server prefix', () => {
  for (const [address, base] of [
    ['chat.example.com', 'https://chat.example.com'],
    ['wss://CHAT.example.com:8080/a/b/ws/', 'https://chat.example.com:8080/a/b'],
    ['https://chat.example.com/群聊', 'https://chat.example.com/%E7%BE%A4%E8%81%8A'],
    ['203.0.113.7:8000', 'http://203.0.113.7:8000'],
    ['http://203.0.113.7:9000/', 'http://203.0.113.7:9000'],
    ['http://chat.example.com/bandit', 'http://chat.example.com/bandit'],
    ['ws://192.168.1.22:8000/ws', 'http://192.168.1.22:8000'],
    ['[2001:db8::1]:8000', 'http://[2001:db8::1]:8000'],
    ['127.0.0.1:8000', 'http://127.0.0.1:8000'],
    ['ws://[::1]:8000/ws', 'http://[::1]:8000']
  ]) {
    const link = invitationLink({ ...profile, address })
    assert.equal(link, base + '/invite#' + profile.code)
    const target = { address: base, code: profile.code }
    assert.deepEqual(parseInvitation(link), target)
    const deep = 'deskbandit://join?link=' + encodeURIComponent(link)
    assert.deepEqual(invitationFromArgs(['DeskBandit.exe', '--', deep, '--other']), target)
    assert.equal(invitationFromArgs([link]), undefined)
  }
})

test('dynamic rooms only accept five uppercase letters and fixed codes retain their case', () => {
  const inviteId = 'a'.repeat(16)
  const prefix = 'https://chat.example.com/invite#'
  const link = prefix + 'MANGO.' + inviteId
  assert.deepEqual(parseInvitation(link), { address: 'https://chat.example.com', code: 'MANGO', inviteId })
  assert.equal(joinFrame({ ...profile, code: 'MANGO', create: true }).hello.code, 'MANGO')
  assert.equal(joinFrame({ ...profile, code: 'MANGO' }).hello.code, 'MANGO')
  for (const code of ['ABCD', 'ABCDEF', 'AbcdE', 'A2CDZ', 'AB-CD', 'A_BCD', '桃子']) {
    assert.throws(() => joinFrame({ ...profile, code }))
    assert.throws(() => joinFrame({ ...profile, create: true, code }))
    assert.equal(parseInvitation(prefix + code + '.' + inviteId), undefined)
  }
  assert.throws(() => joinFrame({ ...profile, create: true }))
  assert.throws(() => joinFrame({ ...profile, inviteId }))
  assert.equal(parseInvitation(prefix + profile.code + '.' + inviteId), undefined)
  assert.throws(() => readFrame(JSON.stringify({ ...room, access: { code: profile.code, owner: 1, inviteId } })))
  assert.equal(joinFrame(profile).hello.code, profile.code)
})

test('invalid links cannot inject credentials, alternate actions, settings or other protocols', () => {
  const link = invitationLink(profile)
  for (const bad of [link.replace('https:', 'ftp:'), link.replace('chat.', 'user@chat.'), link + '&ai=true',
    link.replace('https://', 'http://user:password@'),
    link.replace('/invite#', '/invite?server=other#'), link.replace('invite', 'ws'), link.replace(profile.code, 'abc'),
    link + '#other', link + '/more', link.replace('https:', 'file:'), 'deskbandit://join?link=%',
    'deskbandit://quit?link=' + encodeURIComponent(link), 'deskbandit://join?link=' + encodeURIComponent(link) + '&extra=1']) {
    assert.equal(parseInvitation(bad), undefined)
  }
})

test('direct room connections support public and LAN HTTP while preserving secure schemes', () => {
  assert.equal(roomEndpoint('203.0.113.7:8000'), 'ws://203.0.113.7:8000/ws')
  assert.equal(roomEndpoint('http://203.0.113.7:8000'), 'ws://203.0.113.7:8000/ws')
  assert.equal(roomEndpoint('http://192.168.1.1'), 'ws://192.168.1.1/ws')
  assert.equal(roomEndpoint('ws://chat.example.com/prefix/ws'), 'ws://chat.example.com/prefix/ws')
  assert.equal(roomEndpoint('https://203.0.113.7:8000'), 'wss://203.0.113.7:8000/ws')
  assert.equal(roomEndpoint('chat.example.com'), 'wss://chat.example.com/ws')
  assert.equal(roomEndpoint('https://chat.example.com/path/'), 'wss://chat.example.com/path/ws')
  assert.equal(roomEndpoint('wss://chat.example.com/ws/'), 'wss://chat.example.com/ws')
  assert.equal(roomEndpoint('127.0.0.1:8000'), 'ws://127.0.0.1:8000/ws')
  assert.equal(roomEndpoint('http://[::1]:8000'), 'ws://[::1]:8000/ws')
})

test('room endpoints reject credentials, invalid ports, unsupported schemes and URL secrets', () => {
  for (const url of ['http://user:secret@203.0.113.7', 'http://203.0.113.7:70000', 'file:///tmp/test', 'ftp://chat.example.com',
    'wss://a:b@chat.example.com', 'chat.example.com?token=x', 'chat.example.com#code']) {
    assert.equal(roomEndpoint(url), undefined)
  }
  assert.throws(() => joinFrame({ ...profile, pet: ' ' }))
  assert.throws(() => joinFrame({ ...profile, code: '1234' }))
})

test('room IPC uses server-assigned identities and a limited set of gestures', () => {
  assert.deepEqual(checkPost({ type: 'sticker', sticker: 1, sender: 2, url: 'remote' }), { type: 'sticker', sticker: 1 })
  for (const post of [{ type: 'sticker', sticker: '1' }, { type: 'sticker', sticker: 18 },
    { type: 'action', action: 'sleep' }, { type: 'action', action: 'toString' }, { type: 'chat', text: '', ask: true },
    { type: 'ai', text: 'impersonation', action: 'dance', replyTo: 1 }]) {
    assert.throws(() => checkPost(post))
  }
  const action = { type: 'action', pair: 2, id: 1, sender: 1, action: 'hug' }
  assert.deepEqual(readFrame(JSON.stringify(action), room), action)
  for (const event of [{ ...action, sender: 3 }, { ...action, pair: 1 }, { ...action, action: 'wake' },
    { ...room, members: [alice, alice] }, { ...room, self: 3 }, { ...room, members: [{ ...alice, pet: '\n' }] }]) {
    assert.throws(() => readFrame(JSON.stringify(event), room))
  }
})

function connect(t, generate, ai = true, history) {
  let socket
  class FakeSocket {
    static OPEN = 1
    sent = []
    readyState = 1
    constructor(url) { this.url = url; socket = this }
    send(data) { this.sent.push(JSON.parse(data)) }
    incoming(frame) { this.onmessage({ data: JSON.stringify(frame) }) }
    close() { this.readyState = 3 }
  }
  const previous = globalThis.WebSocket
  globalThis.WebSocket = FakeSocket
  const events = []
  const client = new RoomClient(generate, event => events.push(event))
  t.after(() => { client.leave(); globalThis.WebSocket = previous })
  client.join({ ...profile, ai }, ai ? model : undefined, 'gentle', history)
  socket.onopen()
  assert.equal(socket.url, 'wss://chat.example.com/ws')
  assert.deepEqual(socket.sent, [{ type: 'join', code: profile.code, name: '小松', pet: '栗子', ai }])
  socket.incoming({ ...room, members: [{ ...alice, ai }, bob] })
  return { socket, client, events }
}

const invited = { id: 1, pair: 2, type: 'chat', text: '大家好', sender: 2, ask: true }

test('local room transcripts survive restarts, keep sender snapshots and stay out of model context', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'deskbandit-rooms-'))
  const file = join(folder, 'deskbandit.db')
  let chat = new Chat(file, async () => {})
  t.after(() => { chat.close(); rmSync(folder, { recursive: true, force: true }) })
  const requests = []
  const { client, socket, events } = connect(t, async (request, emit) => {
    requests.push(request)
    emit('收到')
  }, true, chat.rooms)
  const old = { ...invited, text: '上次的群聊', target: 2 }
  socket.incoming(old)
  socket.incoming(old)
  socket.incoming({ type: 'ai', pair: 2, id: 2, sender: 2, replyTo: 1, action: 'hug', text: '上次的回答' })
  socket.incoming({ type: 'sticker', pair: 2, id: 3, sender: 1, sticker: 12 })
  socket.incoming({ ...room, pair: 3, members: [alice, { ...bob, name: '新人' }] })
  socket.incoming({ type: 'action', pair: 3, id: 4, sender: 2, action: 'dance' })
  client.post(3, { type: 'chat', text: '未确认的消息', ask: false })
  client.leave()
  chat.close()
  const db = new DatabaseSync(file)
  const stored = JSON.stringify(db.prepare('SELECT * FROM room_messages').all())
  db.close()
  assert.doesNotMatch(stored, /test-only-12345678|secret-model-key|未确认的消息/)
  chat = new Chat(file, async () => {})
  assert.deepEqual(chat.history(), [])
  chat.clear()
  assert.equal(chat.rooms.list()[0].count, 4)
  client.join({ ...profile, address: 'https://CHAT.example.com/ws' }, model, 'gentle', chat.rooms)
  const next = client.socket
  next.onopen()
  next.incoming({ ...room, self: 2, members: [{ ...alice, id: 2 }, { ...bob, id: 1 }] })
  const restored = events.at(-1)
  assert.equal(restored.type, 'history')
  assert.deepEqual(restored.entries.map(e => [e.message.type, e.name, e.mine]), [
    ['chat', bob.name, false], ['ai', bob.name, false], ['sticker', alice.name, true], ['action', '新人', false]
  ])
  assert.equal(restored.entries[0].targetPet, bob.pet)
  assert.equal(requests.length, 0)
  assert.equal(next.sent.length, 1)
  next.incoming({ ...invited, sender: 1, text: '新话题' })
  await setImmediate()
  assert.equal(requests.length, 1)
  assert.doesNotMatch(JSON.stringify(requests), /上次的群聊|上次的回答/)
  assert.equal(chat.rooms.list()[0].count, 5)
})

test('server, fixed code and room lifetime partition local pages and deletion', t => {
  const chat = new Chat(':memory:', async () => {})
  t.after(() => chat.close())
  const endpoint = roomEndpoint(profile.address)
  const a = roomScope(endpoint, profile.code)
  const b = roomScope(endpoint, profile.code + '2')
  const c = roomScope(endpoint + '/other/ws', profile.code)
  const d = roomScope('ws://elsewhere/ws', profile.code)
  for (const scope of [a, b, c, d]) chat.rooms.append(scope, invited, room)
  for (let id = 2; id <= 205; id++) chat.rooms.append(a, { ...invited, id }, room)
  assert.deepEqual(chat.rooms.list().map(r => r.count), [205, 1, 1, 1])
  const latest = chat.rooms.page(a.key)
  const older = chat.rooms.page(a.key, latest.entries[0].localId)
  const first = chat.rooms.page(a.key, older.entries[0].localId)
  assert.deepEqual([latest.more, older.more, first.more], [true, true, false])
  assert.deepEqual([...first.entries, ...older.entries, ...latest.entries].map(x => x.message.id),
    Array.from({ length: 205 }, (_, i) => i + 1))
  assert.throws(() => chat.rooms.clear(''))
  assert.throws(() => chat.rooms.page(a.key, -1))
  chat.rooms.clear(a.key)
  assert.equal(chat.rooms.list().length, 3)
  assert.deepEqual(chat.rooms.page(a.key).entries, [])
  assert.equal(chat.rooms.page(b.key).entries.length, 1)
})

test('offline rotation preserves room identity, while recycling a short code starts a fresh history', t => {
  const chat = new Chat(':memory:', async () => {})
  t.after(() => chat.close())
  const { client, events } = connect(t, async () => {})
  const first = { code: 'MANGO', owner: 1, inviteId: 'a'.repeat(16), roomId: 'r'.repeat(16) }
  const rotated = { ...first, code: 'PEACH', inviteId: 'b'.repeat(16) }
  const joinRoom = access => {
    client.join({ ...profile, code: access.code }, model, 'gentle', chat.rooms)
    const current = client.socket
    current.onopen()
    current.incoming({ ...room, access })
    return current
  }
  const original = joinRoom(first)
  original.incoming({ ...invited, ask: false })
  client.leave()
  const next = joinRoom(rotated)
  assert.equal(events.at(-1).type, 'history')
  assert.equal(events.at(-1).entries[0].message.text, invited.text)
  next.incoming({ type: 'access', pair: 2, access: { ...first, roomId: 'x'.repeat(16) } })
  assert.equal(events.at(-1).type, 'closed')
  const recycled = joinRoom({ ...first, inviteId: 'c'.repeat(16), roomId: 'y'.repeat(16) })
  assert.equal(events.at(-1).type, 'room')
  recycled.incoming({ ...invited, ask: false, text: '新房间' })
  assert.deepEqual(chat.rooms.list().map(r => r.latest.message.text), ['新房间', invited.text])
  assert.doesNotMatch(JSON.stringify(chat.rooms.list()), /MANGO|PEACH|aaaaaaaaaaaaaaaa|rrrrrrrrrrrrrrrr/)
})

test('old relays keep local history on witnessed code rotations and a failed write does not disconnect', t => {
  const chat = new Chat(':memory:', async () => {})
  t.after(() => chat.close())
  const { client, events } = connect(t, async () => {})
  const access = { code: 'MANGO', owner: 1, inviteId: 'a'.repeat(16) }
  client.join({ ...profile, code: access.code }, model, 'gentle', chat.rooms)
  const socket = client.socket
  socket.onopen()
  socket.incoming({ ...room, access })
  socket.incoming({ ...invited, ask: false })
  const rotated = { ...access, code: 'PEACH', inviteId: 'b'.repeat(16) }
  socket.incoming({ type: 'access', pair: 2, access: rotated })
  const key = roomScope(roomEndpoint(profile.address), rotated.code, rotated).key
  assert.equal(chat.rooms.page(key).entries.length, 1)
  client.leave()
  client.join({ ...profile, code: rotated.code }, model, 'gentle', chat.rooms)
  const rejoined = client.socket
  rejoined.onopen()
  rejoined.incoming({ ...room, access: rotated })
  assert.equal(events.at(-1).type, 'history')
  assert.equal(events.at(-1).entries[0].message.text, invited.text)
  chat.rooms.append = () => { throw new Error('disk full') }
  rejoined.incoming({ ...invited, id: 2, ask: false })
  assert.equal(events.at(-1).type, 'notice')
  assert.equal(client.inviteCode, rotated.code)
})
test('only an active room can produce a shareable invitation', t => {
  const { client } = connect(t, async () => {})
  assert.equal(client.inviteLink, invitationLink(profile))
  client.leave()
  assert.throws(() => client.inviteLink)
})

test('dynamic creation, changing codes and opening versioned links all use the active room', t => {
  const { client, events } = connect(t, async () => {})
  client.join({ ...profile, create: true, code: '', ai: false }, undefined, 'gentle')
  const host = client.socket
  host.onopen()
  assert.deepEqual(host.sent, [{ type: 'create', name: alice.name, pet: alice.pet, ai: false }])
  assert.throws(() => client.inviteLink)
  const access = { owner: 1, code: 'PARTY', inviteId: 'a'.repeat(16) }
  host.incoming({ ...room, pair: 1, members: [{ ...alice, ai: false }], access })
  assert.equal(client.inviteCode, access.code)
  const original = client.inviteLink
  assert.throws(() => client.rotateCode(1, 'bad!'))
  assert.throws(() => client.rotateCode(1, profile.code))
  assert.throws(() => client.rotateCode(2, 'OTHER'))
  client.rotateCode(1, 'OTHER')
  assert.deepEqual(host.sent.at(-1), { type: 'rotate', pair: 1, code: 'OTHER' })
  host.incoming({ type: 'code-error', pair: 1, reason: 'taken' })
  assert.equal(events.at(-1).reason, 'taken')
  assert.equal(client.inviteLink, original)
  client.rotateCode(1, '')
  assert.deepEqual(host.sent.at(-1), { type: 'rotate', pair: 1 })
  const updated = { ...access, code: 'LEMON', inviteId: 'b'.repeat(16) }
  host.incoming({ type: 'access', pair: 1, access: updated })
  const link = parseInvitation(client.inviteLink)
  assert.deepEqual(link, { address: 'https://chat.example.com', code: updated.code, inviteId: updated.inviteId })
  const deep = 'deskbandit://join?link=' + encodeURIComponent(client.inviteLink)
  assert.deepEqual(invitationFromArgs([deep]), link)
  assert.equal(parseInvitation(client.inviteLink + 'x'), undefined)
  assert.throws(() => joinFrame({ ...profile, ...link, create: true }))
  client.join({ ...profile, ...link }, model, 'gentle')
  const guest = client.socket
  guest.onopen()
  assert.equal(guest.sent[0].inviteId, updated.inviteId)
  guest.incoming({ ...room, access: { ...updated, owner: 2 } })
  assert.throws(() => client.rotateCode(2, 'OTHER'))
  guest.incoming({ type: 'access', pair: 2, access: { ...access, owner: 2 } })
  assert.equal(client.inviteLink, original)
  guest.incoming({ ...room, pair: 3, members: [alice], access })
  client.rotateCode(3, 'CLOUD')
  assert.equal(guest.sent.at(-1).code, 'CLOUD')
})

test('a recycled room code must not silently join a different invitation', t => {
  const { client, events } = connect(t, async () => {})
  client.join({ ...profile, code: 'PARTY', inviteId: 'a'.repeat(16) }, model, 'gentle')
  const socket = client.socket
  socket.onopen()
  socket.incoming({ ...room, access: { code: 'PARTY', owner: 2, inviteId: 'b'.repeat(16) } })
  assert.equal(events.at(-1).type, 'closed')
  assert.throws(() => client.inviteLink)
})

test('only explicit human invitations call the local model, never AI messages or stickers', async t => {
  const requests = []
  const { socket } = connect(t, async (request, emit) => {
    requests.push(request)
    emit('{"action":"hug","text":"你好！","memory":{"text":"不共享"}}')
  })
  socket.incoming({ ...invited, ask: false })
  socket.incoming({ type: 'sticker', pair: 2, id: 2, sender: 1, sticker: 12 })
  socket.incoming({ ...invited, id: 3 })
  socket.incoming({ ...invited, id: 3 }) // Repeated delivery must not duplicate a request.
  socket.incoming({ type: 'ai', pair: 2, id: 4, sender: 2, replyTo: 3, text: '嗨', action: 'greet' })
  await setImmediate()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].key, model.key)
  assert.match(requests[0].messages[0].content, /温柔耐心/)
  assert.match(requests[0].messages[1].content, /抱一下/)
  assert.ok(!JSON.stringify(requests[0]).includes(profile.code))
  assert.deepEqual(socket.sent.slice(1), [{ type: 'ai', text: '你好！', action: 'hug', pair: 2, replyTo: 3 }])
})

test('a group invitation only calls the named local model and carries the current roster', async t => {
  const requests = []
  const { client, socket } = connect(t, async (request, emit) => {
    requests.push(request)
    emit('来了')
  })
  const group = { ...room, capacity: 10, pair: 3, members: [
    alice, bob, { id: 10, pet: '桃子', name: '小秋', ai: false }
  ] }
  socket.incoming(group)
  socket.incoming({ ...invited, pair: 3, target: 2 })
  assert.equal(requests.length, 0)
  socket.incoming({ ...invited, pair: 3, sender: 10, target: 1, id: 2 })
  await setImmediate()
  assert.equal(requests.length, 1)
  assert.match(requests[0].messages.at(-1).content, /桃子/)
  assert.equal(socket.sent.at(-1).replyTo, 2)
  client.post(3, { type: 'chat', text: '点名', ask: true, target: 2 })
  assert.equal(socket.sent.at(-1).target, 2)
  for (const target of [0, 3, 10, '1']) {
    assert.throws(() => client.post(3, { type: 'chat', text: '点名', ask: true, target }))
  }
  assert.throws(() => readFrame(JSON.stringify({ ...group, capacity: 2 })))
  assert.throws(() => readFrame(JSON.stringify({ ...group, capacity: 99 })))
})

test('a user can join without a model and never receives a billable invitation', async t => {
  let calls = 0
  const { socket, client } = connect(t, async () => { calls++ }, false)
  socket.incoming(invited)
  client.post(2, { type: 'action', action: 'dance' })
  assert.equal(calls, 0)
  assert.deepEqual(socket.sent.at(-1), { type: 'action', action: 'dance', pair: 2 })
  assert.throws(() => client.post(1, { type: 'action', action: 'dance' }))
})

test('server AI needs no local connection and cannot switch on a local worker', async t => {
  let calls = 0
  const { client, events } = connect(t, async () => { calls++ }, false)
  client.join({ ...profile, serverAI: true }, undefined, 'focused')
  const socket = client.socket
  socket.onopen()
  assert.equal(socket.sent[0].serverAI, true)
  assert.equal(socket.sent[0].voice, 'focused')
  socket.incoming({ ...room, members: [{ ...alice, serverAI: true }, bob] })
  socket.incoming(invited)
  socket.incoming({ type: 'model', pair: 2, sender: 1, status: 'thinking' })
  assert.equal(events.at(-1).status, 'thinking')
  socket.incoming({ type: 'ai', pair: 2, id: 2, sender: 1, text: '好呀', action: 'hug', replyTo: 1 })
  assert.equal(events.at(-1).text, '好呀')
  assert.equal(calls, 0)
  assert.equal(socket.sent.length, 1)
})

test('a change of partner aborts the worker and drops late answers and queued invitations', async t => {
  const { promise, resolve } = Promise.withResolvers()
  const signals = []
  const { socket } = connect(t, async (_, emit, signal) => {
    signals.push(signal)
    await promise
    emit('旧消息')
  })
  socket.incoming(invited)
  socket.incoming({ ...invited, id: 2 })
  socket.incoming({ ...room, pair: 3, members: [alice] })
  socket.incoming({ ...room, pair: 4 })
  resolve()
  await setImmediate()
  assert.equal(signals.length, 1)
  assert.ok(signals[0].aborted)
  assert.equal(socket.sent.length, 1)
})
