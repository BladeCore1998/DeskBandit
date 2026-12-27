import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Chat } from '../src/main/agent/chat.mts'
import { updateConnection } from '../src/main/agent/settings.mts'
import { requestCompletion } from '../src/agent/completion.mts'

const connection = { baseURL: 'https://example.test/v1', model: 'chat', key: '', sharePet: false }

test('Go chat sends the client name and a stable session only to Go, resetting it on clear', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deskbandit-go-'))
  const open = () => new Chat(join(dir, 'chat.db'), requestCompletion)
  let chat = open()
  const original = globalThis.fetch
  t.after(() => {
    globalThis.fetch = original
    chat.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const calls = []
  globalThis.fetch = async (url, init) => {
    const headers = new Headers(init.headers)
    const session = headers.get('x-opencode-session')
    calls.push({ url, session, client: headers.get('user-agent'), model: JSON.parse(init.body).model })
    if (url.startsWith('https://opencode.ai/') && !session) {
      return Response.json({ error: { type: 'MissingSessionID' } }, { status: 400 })
    }
    return Response.json({ choices: [{ message: { content: '你好' } }] })
  }
  const go = updateConnection({
    ...connection, baseURL: 'https://opencode.ai/inference/go/openai/v1/chat/completions',
    model: 'deepseek-v4.1-flash', key: 'mock'
  })
  chat.configure(go)
  await chat.send('111')
  assert.equal(chat.progress.activity, 'done', chat.progress.error)
  assert.equal(calls[0].url, 'https://opencode.ai/inference/go/openai/v1/chat/completions')
  assert.equal(calls[0].model, go.model)
  assert.match(calls[0].client, /^DeskBandit/)
  assert.match(calls[0].session, /^ses_[a-z0-9-]+$/i)
  chat.close()
  chat = open()
  chat.configure(go)
  await chat.send('接着说')
  assert.equal(calls[1].session, calls[0].session)
  chat.clear()
  await chat.send('新对话')
  assert.ok(calls[2].session)
  assert.notEqual(calls[2].session, calls[0].session)
  chat.configure(updateConnection({ ...go, baseURL: 'https://api.deepseek.com' }))
  await chat.send('111')
  assert.equal(calls[3].url, 'https://api.deepseek.com/chat/completions')
  assert.equal(calls[3].model, 'deepseek-flash')
  assert.equal(calls[3].session, null)
})

test('only completed turns persist across launches and go to the same model', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deskbandit-'))
  const requests = []
  const open = () => new Chat(join(dir, 'chat.db'), async (request, emit) => {
    requests.push(request.messages)
    emit('记住')
    emit('了！')
  })
  const first = open()
  first.configure(connection)
  await first.send('叫我阿星吧')
  first.close()

  const chat = open()
  t.after(() => {
    chat.close()
    rmSync(dir, { recursive: true, force: true })
  })
  chat.configure(connection)
  assert.deepEqual(chat.history(), [{ question: '叫我阿星吧', answer: '记住了！' }])
  await chat.send('我叫什么？')
  assert.match(requests[1][0].content, /小迪/)
  assert.match(requests[1][0].content, /活泼/)
  assert.deepEqual(requests[1].slice(1), [
    { role: 'user', content: '叫我阿星吧' },
    { role: 'assistant', content: '记住了！' },
    { role: 'user', content: '我叫什么？' }
  ])
  chat.configure({ ...connection, baseURL: 'https://another.test/v1' })
  assert.deepEqual(chat.history(), [])
  await chat.send('你好')
  assert.equal(requests[2].length, 2)
  chat.configure(connection)
  chat.clear()
  assert.deepEqual(chat.history(), [])
})

test('stopping during streaming immediately frees the panel and ignores late replies', async t => {
  let release
  const activities = []
  const chat = new Chat(':memory:', async ({ messages }, emit, signal) => {
    if (messages.at(-1).content === '下一条') {
      assert.equal(messages.length, 2)
      emit('好的')
      return
    }
    emit('半截')
    await new Promise(resolve => { release = resolve })
    assert.equal(signal.aborted, true)
    emit('迟到的文字')
  }, progress => activities.push(progress.activity))
  t.after(() => chat.close())
  chat.configure(connection)
  const pending = chat.send('先停下')
  assert.equal(chat.progress.turn.answer, '半截')
  await assert.rejects(chat.send('多发一条'), /回复/)
  chat.cancel()
  await chat.send('下一条')
  release()
  await pending
  assert.deepEqual(activities, ['thinking', 'replying', 'idle', 'thinking', 'replying', 'done'])
  assert.deepEqual(chat.history(), [{ question: '下一条', answer: '好的' }])
})

test('pet events stay local unless opted in, expire and disappear on clearing', async t => {
  const prompts = []
  const chat = new Chat(':memory:', async ({ messages }, emit) => {
    prompts.push(messages[0].content)
    emit('嗯！')
  })
  t.after(() => chat.close())
  chat.configure(connection)
  chat.observe('feed')
  await chat.send('刚才呢')
  chat.configure({ ...connection, sharePet: true })
  chat.observe('feed')
  await chat.send('好吃吗')
  chat.observe('feed', Date.now() - 121000)
  await chat.send('现在呢')
  chat.observe('feed')
  chat.clear()
  await chat.send('还记得吗')
  assert.deepEqual(prompts.map(text => text.includes('用户喂了你一块干脆面')), [false, true, false, false])
  chat.observe('dance')
  await chat.send('刚才跳的什么舞？')
  assert.match(prompts.at(-1), /用户让你跳了摆爪舞/)
  assert.doesNotMatch(prompts.at(-1), /用户喂了你/)
})
