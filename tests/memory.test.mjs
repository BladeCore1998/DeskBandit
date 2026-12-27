import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Chat } from '../src/main/agent/chat.mts'
import { mentionedDay } from '../src/main/agent/bond.mts'

const connection = { baseURL: 'https://example.test/v1', model: 'chat', key: '', sharePet: true }
function session(t, file = ':memory:', respond = (_, emit) => emit('收到。')) {
  const calls = []
  const chat = new Chat(file, async (request, emit, signal) => {
    calls.push(request)
    await respond(request, emit, signal)
  })
  chat.configure(connection)
  t.after(() => {
    chat.close()
    if (file !== ':memory:') rmSync(dirname(file), { recursive: true, force: true, maxRetries: 4 })
  })
  return { chat, calls, last: () => calls.at(-1).messages.at(-1).content }
}

function database() {
  const dir = mkdtempSync(join(tmpdir(), 'bandit-memory-'))
  return join(dir, 'deskbandit.db')
}

function calendar(t) {
  const original = Date.now
  let day = 1
  Date.now = () => new Date(2026, 11, day, 17).getTime()
  t.after(() => { Date.now = original })
  return n => { day = n }
}

test('old notebooks upgrade in place without reviving pre-cutoff history or inventing dates', async t => {
  const file = database()
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE chat_turns(id INTEGER PRIMARY KEY, scope TEXT, question TEXT, answer TEXT); CREATE TABLE notebooks(scope TEXT PRIMARY KEY,data TEXT)')
  const scope = JSON.stringify([connection.baseURL, connection.model])
  db.prepare('INSERT INTO chat_turns VALUES(1,?,?,?)').run(scope, '旧称呼', '旧答复')
  db.prepare('INSERT INTO notebooks VALUES(?,?)').run(scope, JSON.stringify({
    enabled: true, suggest: true, after: 1, sequence: 3, notes: [{ id: 3, kind: 'name', text: '星星' }]
  }))
  db.close()
  const { chat, calls } = session(t, file)
  assert.equal(chat.notebook().bond.days, 0)
  assert.equal(chat.notebook().budget, 8192)
  await chat.send('你好')
  assert.equal(chat.history().length, 2)
  assert.match(calls[0].messages.at(-1).content, /星星/)
  assert.doesNotMatch(JSON.stringify(calls), /旧称呼|旧答复/)
  assert.equal(chat.notebook().bond.days, 1)
})

test('dynamic whole-turn window, rolling decisions, persisted summary and fresh start', async t => {
  const file = database()
  const { chat, calls, last } = session(t, file)
  chat.change({ type: 'budget', value: 4096 })
  await chat.send('最终决定项目代号是蓝莓。')
  for (let i = 0; i < 40; i++) await chat.send('闲聊第' + i + '轮')
  assert.equal(chat.notebook().report.turns, 32)
  assert.equal(chat.notebook().summarized, 8)
  assert.match(last(), /蓝莓/)
  assert.doesNotMatch(last().split('本次消息')[0], /闲聊第39轮|闲聊第7轮/)
  assert.equal(calls.at(-1).messages[1].content, '闲聊第7轮')
  assert.equal(calls.at(-1).messages[2].content, '收到。')
  for (let i = 0; i < 4; i++) await chat.send('这是长对话'.repeat(115) + i)
  const { report, summary } = chat.notebook()
  assert(report.turns < 8 && report.tokens <= 3277 && report.summary)
  assert(summary.length <= 10)
  assert.match(last(), /蓝莓/)
  const next = new Chat(file, async (_, emit) => emit('重新打开。'))
  next.configure(connection)
  assert.deepEqual(next.notebook().summary, summary)
  next.close()
  chat.change({ type: 'fresh' })
  assert.equal(chat.notebook().summarized, 0)
  await chat.send('新话题')
  assert.equal(calls.at(-1).messages.length, 2)
  assert.equal(last(), '新话题')
  assert.equal(chat.history().length, 46)
  assert.throws(() => chat.change({ type: 'budget', value: -1 }))
  await assert.rejects(chat.send('极'.repeat(4000)), /预算/)
  chat.change({ type: 'budget', value: 16384 })
  await chat.send('极'.repeat(4000))
  assert.equal(chat.progress.activity, 'done')
})

test('increasing the budget restores recent turns verbatim without duplicating their summary', async t => {
  const { chat, calls, last } = session(t)
  chat.change({ type: 'budget', value: 4096 })
  for (let i = 0; i < 5; i++) await chat.send('项目代号红莓' + i + '。' + '讨论'.repeat(240))
  assert(chat.notebook().report.summary)
  chat.change({ type: 'budget', value: 16384 })
  await chat.send('接着聊')
  assert.equal(chat.notebook().report.turns, 5)
  assert.equal(chat.notebook().report.summary, false)
  assert.equal(last(), '接着聊')
  assert.match(calls.at(-1).messages[1].content, /^项目代号红莓0/)
})

test('calendar recall handles relative dates, weekdays and anniversaries without unrelated matches', async t => {
  const day = calendar(t)
  const { chat, last } = session(t)
  assert.equal(mentionedDay('下周三', '2026-12-01'), '2026-12-09')
  assert.equal(mentionedDay('3月1日', '2026-12-01'), '2026-03-01')
  assert.equal(mentionedDay('2026年2月29号', '2026-12-01'), undefined)
  await chat.send('下周三我要去面试')
  const note = chat.notebook().suggestion
  assert.equal(note.date, '2026-12-09')
  chat.change({ type: 'save', note })
  day(9)
  await chat.send('我今天很开心')
  assert.equal(last(), '我今天很开心')
  day(12)
  for (const q of ['三天前有什么安排？', '2026年12月9号有什么事？', '这周三有什么计划？']) {
    await chat.send(q)
    assert.match(last(), /面试/)
    assert.equal(chat.notebook().report.recalled[0].reason, '日期')
  }
  day(374)
  await chat.send('去年的今天发生了什么？')
  assert.match(last(), /面试/)
})

test('local vectors retrieve related ideas without literal keywords and keep unrelated details out', async t => {
  const { chat, last } = session(t)
  for (const [keyword, text] of [['钢琴','我在学弹钢琴'], ['猫咪','我家猫咪叫布丁'], ['DeskBandit','我的项目是桌宠']]) {
    chat.change({ type: 'save', note: { kind: 'topic', keyword, text } })
  }
  await chat.send('如何学音乐')
  assert.match(last(), /钢琴/)
  assert.deepEqual(chat.notebook().report.recalled, [{ id: 1, reason: '语义' }])
  assert(chat.notebook().report.offline)
  await chat.send('我家毛孩子叫什么？')
  assert.match(last(), /布丁/)
  assert.doesNotMatch(last(), /钢琴|桌宠/)
  await chat.send('周末做什么？')
  assert.equal(last(), '周末做什么？')
  assert.throws(() => chat.change({ type: 'save', note: { kind: 'topic', keyword: '宠物', text: '我家猫咪叫布丁！' } }), /已存在/)
})

test('model drafts need exact user evidence and explicit review, metadata stays out of history', async t => {
  let memory = { kind: 'topic', text: '工作室叫半夏', keyword: '工作室', id: 92, checkIn: true }
  const { chat, calls, last } = session(t, ':memory:', (_, emit) => {
    const raw = JSON.stringify({ memory, action: 'happy', text: '好听！' }, null, 2)
    emit(raw.slice(0, 59))
    emit(raw.slice(59))
  })
  await chat.send('我的工作室叫半夏。这是我最喜欢的名字。')
  assert.deepEqual(chat.notebook().suggestion, { kind: 'topic', text: '工作室叫半夏', keyword: '工作室' })
  assert.equal(chat.notebook().notes.length, 0)
  assert.equal(chat.history()[0].answer, '好听！')
  assert.equal(calls.length, 1)
  chat.change({ type: 'save', note: chat.notebook().suggestion })
  await chat.send('聊聊工作室')
  assert.match(last(), /半夏/)
  assert.equal(chat.notebook().suggestion, undefined)
  memory = { kind: 'event', text: '明天去领奖', keyword: '领奖', checkIn: true }
  for (const question of ['你知道吗？','比如明天去领奖？','明天去领奖，别记住','明天去领奖，密码是 333']) {
    await chat.send(question)
    assert.equal(chat.notebook().suggestion, undefined)
  }
  await chat.send('明天去领奖')
  assert.equal(chat.notebook().suggestion.checkIn, false)
  chat.change({ type: 'suggest', value: false })
  await chat.send('明天去领奖')
  assert.equal(chat.notebook().suggestion, undefined)
  assert.doesNotMatch(calls.at(-1).messages[0].content, /memory 字段/)
})

test('dates and desktop follow-ups stay local, opt-in, once per day and carry into the next answer', async t => {
  const day = calendar(t)
  const { chat, calls, last } = session(t)
  await chat.send('明天我要去面试')
  const draft = chat.notebook().suggestion
  assert.equal(draft.date, '2026-12-02')
  chat.change({ type: 'save', note: draft })
  chat.clear()
  day(3)
  assert.equal(chat.checkIn(), undefined)
  await chat.send('昨天有什么事？')
  assert.match(last(), /2026-12-02.*面试/)
  chat.change({ type: 'save', note: { ...chat.notebook().notes[0], checkIn: true } })
  assert.match(chat.checkIn(), /面试/)
  assert.equal(chat.checkIn(), undefined)
  assert.equal(calls.length, 2)
  await chat.send('通过了！')
  assert.match(last(), /面试/)
  assert.equal(chat.notebook().report.recalled[0].reason, '问候')
  const update = chat.notebook().suggestion
  assert.match(update.text, /后续.*通过了！/)
  assert.equal(chat.notebook().notes[0].text, draft.text)
  chat.change({ type: 'save', note: update })
  assert.equal(chat.notebook().notes.length, 1)
  assert.equal(chat.notebook().notes[0].asked, true)
  assert.match(chat.notebook().notes[0].text, /后续.*通过了！/)
  chat.clear()
  day(4)
  assert.equal(chat.checkIn(), undefined)
  assert.throws(() => chat.change({ type: 'save', note: { ...draft, date: '2026-02-30' } }), /日期/)
})

test('days, opt-in interaction habits and temporary mood grow independently for each connection', async t => {
  const day = calendar(t)
  const { chat, calls } = session(t)
  for (let i = 0; i < 3; i++) chat.observe('feed')
  for (let i = 1; i <= 7; i++) {
    day(i)
    await chat.send('你好')
    await chat.send('我今天有点累')
  }
  const { bond } = chat.notebook()
  assert.equal(bond.days, 7)
  assert.equal(bond.turns, 14)
  assert.equal(bond.stage, '熟悉的伙伴')
  assert.equal(bond.habit, '投喂')
  day(8)
  await chat.send('你好')
  assert.match(calls.at(-1).messages.at(-3).content, /2026-12-07.*我今天有点累/)
  assert.match(calls.at(-1).messages[0].content, /熟悉的伙伴.*\n.*投喂.*\n.*有点累/)
  day(10)
  await chat.send('我不开心吗？')
  assert.doesNotMatch(calls.at(-1).messages[0].content, /自述/)
  chat.change({ type: 'growth', value: false })
  await chat.send('我很开心')
  assert.equal(chat.notebook().bond.turns, 16)
  assert.doesNotMatch(calls.at(-1).messages[0].content, /相处阶段/)
  chat.configure({ ...connection, model: 'private' })
  assert.equal(chat.notebook().bond.days, 0)
  assert.equal(chat.notebook().bond.habit, undefined)
  chat.configure({ ...connection, sharePet: false })
  assert.equal(chat.notebook().bond.habit, undefined)
  chat.change({ type: 'resetBond' })
  assert.equal(chat.notebook().bond.days, 0)
})

test('failed or cancelled turns cannot commit summary, draft or growth and forgetting resets Go context', async t => {
  let release
  const { chat, calls } = session(t, ':memory:', async ({ messages }, emit) => {
    emit('好')
    if (messages.at(-1).content.endsWith('等我')) await new Promise(resolve => { release = resolve })
    if (messages.at(-1).content.endsWith('失败')) throw new Error()
  })
  chat.configure({ ...connection, baseURL: 'https://opencode.ai/inference/go/openai/v1' })
  chat.change({ type: 'save', note: { kind: 'name', text: '松松' } })
  for (let i = 0; i < 33; i++) await chat.send('松松在这' + i)
  const failed = chat.send('等我')
  chat.cancel()
  release()
  await failed
  await chat.send('失败')
  assert.equal(chat.notebook().summarized, 0)
  assert.equal(chat.notebook().bond.turns, 33)
  await chat.send('继续')
  assert.equal(chat.notebook().summarized, 1)
  const id = calls.at(-1).sessionId
  chat.change({ type: 'forget', id: 1 })
  assert.deepEqual(chat.notebook().summary, [])
  await chat.send('再见')
  assert.notEqual(calls.at(-1).sessionId, id)
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /松松/)
})
