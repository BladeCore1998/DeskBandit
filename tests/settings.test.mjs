import { test } from 'node:test'
import assert from 'node:assert/strict'
import { updateConnection } from '../src/main/agent/settings.mts'

const saved = { baseURL: 'https://example.test/v1', model: 'a', key: 'keep-me', sharePet: true }
const input = { baseURL: saved.baseURL + '/chat/completions/', model: ' b ', sharePet: false }

test('Flash IDs are specific to the selected provider, including when loading old settings', () => {
  const deepseek = { ...saved, baseURL: 'https://api.deepseek.com', model: 'deepseek-v4.1-flash' }
  assert.equal(updateConnection(deepseek).model, 'deepseek-flash')
  assert.deepEqual(updateConnection({
    ...deepseek, baseURL: deepseek.baseURL + '/chat/completions/', key: undefined
  }, deepseek), { ...deepseek, model: 'deepseek-flash' })
  const go = { ...deepseek, baseURL: 'https://opencode.ai/inference/go/openai/v1' }
  assert.deepEqual(updateConnection(go), go)
  assert.equal(updateConnection({ ...go, model: 'opencode-go/deepseek-v4.1-flash' }).model, go.model)
  assert.equal(updateConnection({ ...go, model: 'deepseek-flash' }).model, go.model)
  assert.equal(updateConnection({ ...deepseek, baseURL: 'api.deepseek.com/v1/chat/completions' }).baseURL,
    'https://api.deepseek.com/v1')
  assert.equal(updateConnection({ ...input, baseURL: 'localhost:8080/v1' }).baseURL, 'http://localhost:8080/v1')
  assert.equal(updateConnection({ ...input, baseURL: 'example.test/v1' }).baseURL, 'https://example.test/v1')
  for (const baseURL of ['https://api.deepseek.com.example.test', saved.baseURL, 'https://opencode.ai/inference/openai/v1']) {
    assert.equal(updateConnection({ ...go, baseURL }).model, go.model)
  }
})

test('only accepts supported reasoning values and leaves old settings on model defaults', () => {
  assert.equal(updateConnection(input).reasoningEffort, undefined)
  for (const reasoningEffort of ['none', 'low', 'medium', 'high', 'xhigh', 'max']) {
    assert.equal(updateConnection({ ...input, reasoningEffort }).reasoningEffort, reasoningEffort)
  }
  for (const reasoningEffort of [true, {}, 'auto', 'toString', 'invalid']) {
    assert.throws(() => updateConnection({ ...input, reasoningEffort }), /推理/)
  }
})

test('normalizes the endpoint and never reuses a key on a changed destination', () => {
  assert.deepEqual(updateConnection(input, saved), { ...saved, model: 'b', sharePet: false })
  assert.equal(updateConnection({ ...input, key: '' }, saved).key, '')
  for (const baseURL of ['https://other.test/v1', 'https://example.test/v2', 'http://127.0.0.1:1122/v1']) {
    assert.equal(updateConnection({ ...input, baseURL }, saved).key, '')
  }
  for (const baseURL of ['file:///abc', 'http://other.test', 'https://user:pass@example.test',
    'https://example.test?token=test', 'http://localhost.example.test', 'not a URL']) {
    assert.throws(() => updateConnection({ ...input, baseURL }, saved))
  }
})
