import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { requestCompletion } from '../src/agent/completion.mts'

async function endpoint(t, respond) {
  const server = createServer(respond).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port + '/v1'
}

const input = {
  model: 'test-model', key: 'mock-token',
  messages: [{ role: 'user', content: '在吗？' }]
}

test('reasoning is opt-in and translated for DeepSeek, Go and generic Chat Completions', async t => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  let sent
  globalThis.fetch = async (url, init) => {
    const { model, messages, stream, ...options } = JSON.parse(init.body)
    sent = options
    return Response.json({ choices: [{ message: { content: '好' } }] })
  }
  const direct = { ...input, baseURL: 'https://api.deepseek.com', model: 'deepseek-flash' }
  const go = { ...input, baseURL: 'https://opencode.ai/inference/go/openai/v1',
    model: 'deepseek-v4.1-flash', sessionId: 'ses_test' }
  for (const target of [direct, go]) {
    await requestCompletion(target, () => {})
    assert.deepEqual(sent, {})
    await requestCompletion({ ...target, reasoningEffort: 'none' }, () => {})
    assert.deepEqual(sent, { thinking: { type: 'disabled' } })
    await requestCompletion({ ...target, reasoningEffort: 'max' }, () => {})
    assert.deepEqual(sent, { thinking: { type: 'enabled' }, reasoning_effort: 'max' })
  }
  for (const reasoningEffort of ['none', 'medium']) {
    await requestCompletion({ ...input, baseURL: 'https://example.test/v1', reasoningEffort }, () => {})
    assert.deepEqual(sent, { reasoning_effort: reasoningEffort })
  }
})

test('sends a chat completion and streams only visible text across split UTF-8 chunks', async t => {
  const baseURL = await endpoint(t, async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(req.method, 'POST')
    assert.equal(req.headers.authorization, 'Bearer mock-token')
    let body = ''
    for await (const chunk of req) body += chunk
    assert.deepEqual(JSON.parse(body), { model: input.model, messages: input.messages, stream: true })
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
    const buf = Buffer.from('data: {"choices":[{"delta":{"content":"在"}}]}\r\n\r\n')
    const split = buf.indexOf('在') + 1
    res.write(buf.subarray(0, split))
    res.write(buf.subarray(split))
    res.write(': ping\n\ndata: {"choices":[{"delta":{"reasoning_content":"private"}}]}\n\n')
    res.end('data: {"choices":[{"delta":{"content":"呢！"}}]}\n\ndata: [DONE]\n\n')
  })
  const text = []
  await requestCompletion({ ...input, baseURL }, delta => text.push(delta))
  assert.deepEqual(text, ['在', '呢！'])
})

test('keyless local models can return a non-streamed JSON reply', async t => {
  const baseURL = await endpoint(t, (req, res) => {
    assert.equal(req.headers.authorization, undefined)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '一块干脆面' } }] }))
  })
  const text = []
  await requestCompletion({ ...input, key: '', baseURL }, delta => text.push(delta))
  assert.deepEqual(text, ['一块干脆面'])
})

test('rejects incomplete streams, redirects and invalid credentials without exposing server data', async t => {
  for (const status of [200, 307, 401]) {
    const baseURL = await endpoint(t, (_, res) => {
      res.writeHead(status, { location: '/other' })
      res.end('data: {"choices":[{"delta":{"content":"mock-token"}}]}\n\n')
    })
    await assert.rejects(requestCompletion({ ...input, baseURL }, () => {}), err => {
      assert.doesNotMatch(err.message, /mock-token/)
      return true
    })
  }
})
