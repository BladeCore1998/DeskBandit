import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Chat } from '../src/main/agent/chat.mts'

const connection = { baseURL: 'https://example.test/v1', model: 'chat', key: '', sharePet: false }
function setup(t, path = ':memory:') {
  const requests = []
  const chat = new Chat(path, async ({ messages }, emit) => {
    requests.push(messages)
    emit('好呀。')
  })
  chat.configure(connection)
  t.after(() => chat.close())
  return { chat, requests }
}

test('normal conversation offers a draft, only explicit approval saves the edited name', async t => {
  const { chat, requests } = setup(t)
  const { builtIn } = chat.notebook()
  assert.equal(builtIn.名字, '小迪')
  assert.match(builtIn.性格, /活泼/)
  assert.match(builtIn.爱好, /干脆面/)
  await chat.send('以后叫我阿星吧。')
  assert.equal(requests.length, 1)
  for (const fact of Object.values(builtIn)) assert.ok(requests[0][0].content.includes(fact))
  assert.equal(requests[0].at(-1).content, '以后叫我阿星吧。')
  assert.equal(chat.notebook().suggestion.text, '阿星')
  assert.deepEqual(chat.notebook().notes, [])
  chat.change({ type: 'dismiss' })
  assert.equal(chat.notebook().suggestion, undefined)
  const draft = await chat.send('小迪，记住：我叫小星')
  assert.equal(requests.length, 1)
  assert.equal(draft.kind, 'name')
  chat.change({ type: 'save', note: { ...draft, text: '星星' } })
  chat.clear()
  await chat.send('我叫什么？')
  assert.match(requests.at(-1).at(-1).content, /星星/)
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /阿星|小星/)
  assert.equal(chat.notebook().notes.length, 1)
  chat.change({ type: 'erase' })
  assert.deepEqual(chat.notebook().builtIn, builtIn)
  assert.deepEqual(chat.notebook().notes, [])
})

test('persistent notes follow the model and endpoint, personality follows Bandit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bandit-book-'))
  const db = join(dir, 'chat.db')
  const prompts = []
  const open = () => new Chat(db, async ({ messages }, emit) => {
    prompts.push(messages)
    emit('嗯！')
  })
  let chat = open()
  try {
    chat.configure(connection)
    chat.change({ type: 'voice', voice: 'gentle' })
    chat.change({ type: 'save', note: { kind: 'topic', keyword: 'DeskBandit', text: '项目用蓝色封面' } })
    chat.change({ type: 'save', note: { kind: 'preference', text: '喜欢短回答' } })
    chat.close()
    chat = open()
    for (const other of [{ ...connection, model: 'other' }, { ...connection, baseURL: 'https://new.test' }]) {
      chat.configure(other)
      assert.equal(chat.notebook().notes.length, 0)
      await chat.send('deskbandit')
      assert.match(prompts.at(-1)[0].content, /温柔耐心/)
      assert.doesNotMatch(JSON.stringify(prompts.at(-1)), /蓝色封面|喜欢短回答/)
    }
    chat.configure(connection)
    await chat.send('周末做什么')
    assert.match(prompts.at(-1).at(-1).content, /喜欢短回答/)
    assert.doesNotMatch(JSON.stringify(prompts.at(-1)), /蓝色封面/)
    await chat.send('继续 deskbandit')
    assert.match(prompts.at(-1).at(-1).content, /蓝色封面/)
    assert.doesNotMatch(prompts.at(-1)[0].content, /蓝色封面|喜欢短回答/)
    assert.equal(chat.history().at(-1).question, '继续 deskbandit')
  } finally {
    chat.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('editing, forgetting and pausing cannot replay a fact through recent chat history', async t => {
  const { chat, requests } = setup(t)
  await chat.send('我叫小鱼')
  chat.change({ type: 'save', note: chat.notebook().suggestion })
  const [entry] = chat.notebook().notes
  chat.change({ type: 'save', note: { ...entry, text: '小熊' } })
  await chat.send('称呼我')
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /小鱼/)
  assert.match(JSON.stringify(requests.at(-1)), /小熊/)
  assert.equal(chat.history()[0].question, '我叫小鱼')
  chat.change({ type: 'enabled', value: false })
  await chat.send('我喜欢果汁')
  assert.equal(chat.notebook().suggestion, undefined)
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /小熊/)
  chat.change({ type: 'enabled', value: true })
  await chat.send('小熊就是我')
  chat.change({ type: 'forget', id: entry.id })
  await chat.send('我是谁？')
  assert.doesNotMatch(JSON.stringify(requests.at(-1)), /小熊/)
  chat.clear()
  await chat.send('你好呀')
  await chat.send('我刚刚说了什么？')
  assert.match(JSON.stringify(requests.at(-1)), /你好呀/)
})

test('suggestions avoid transient, sensitive, negative and ambiguous statements', async t => {
  const { chat, requests } = setup(t)
  for (const sentence of ['我叫你帮忙', '我喜欢什么？', '我叫小李，不要记住', '今天我喜欢喝茶', '我喜欢的密码是xyz', '请不要记住我的名字']) {
    await chat.send(sentence)
    assert.equal(chat.notebook().suggestion, undefined, sentence)
  }
  await chat.send('我更喜欢先看结论')
  assert.equal(chat.notebook().suggestion.kind, 'preference')
  chat.change({ type: 'suggest', value: false })
  await chat.send('我叫阿星')
  assert.equal(chat.notebook().suggestion, undefined)
  const before = requests.length
  await assert.rejects(chat.send('记住：我的 API Key 是 1234'), /敏感/)
  assert.equal(requests.length, before)
  assert.throws(() => chat.change({ type: 'voice', voice: 'invented' }))
  assert.throws(() => chat.change({ type: 'save', note: { kind: 'topic', text: '没有关键词' } }))
})

test('drafts from a local command never leave the app and suggestions distinguish names from questions', async t => {
  const { chat, requests } = setup(t)
  await chat.send('你以后可以叫我阿星。')
  assert.equal(chat.notebook().suggestion?.text, '阿星')
  await chat.send('我叫什么名字')
  assert.equal(chat.notebook().suggestion, undefined)
  const draft = await chat.send('请记住：我的昵称是小鱼')
  assert.deepEqual(draft, { kind: 'name', text: '小鱼' })
  assert.deepEqual(await chat.send('班迪，记住：我叫小鱼'), draft)
  assert.equal(requests.length, 2)
  assert.equal(chat.history().length, 2)
  assert.equal(chat.notebook().notes.length, 0)
})

test('uses at most three matching topics and never acts on the assistant response', async t => {
  const requests = []
  const chat = new Chat(':memory:', async ({ messages }, emit) => {
    requests.push(messages)
    emit('记住：我叫阿星')
  })
  t.after(() => chat.close())
  chat.configure(connection)
  for (const text of ['旧封面', '新配色', '小标题', '首图']) {
    chat.change({ type: 'save', note: { kind: 'topic', keyword: '设计', text } })
  }
  await chat.send('聊聊设计')
  assert.match(requests[0].at(-1).content, /首图.*小标题.*新配色/)
  assert.doesNotMatch(requests[0].at(-1).content, /旧封面/)
  assert.equal(chat.notebook().suggestion, undefined)
  assert.equal(chat.notebook().notes.length, 4)
  chat.change({ type: 'erase' })
  await chat.send('继续设计')
  assert.doesNotMatch(JSON.stringify(requests[1]), /阿星|首图/)
})
