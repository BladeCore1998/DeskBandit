import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chat } from '../src/main/agent/chat.mts'
import { decodeReply } from '../src/main/agent/reply.mts'
import { format, paginate } from '../src/renderer/src/lines.mts'
import { sampleMotion } from '../src/renderer/src/pose.mts'
import { initialState, presentation, reactTo } from '../src/renderer/src/behavior.mts'

const connection = { baseURL: 'https://example.test/v1', model: 'chat', key: '', sharePet: true }
const spoken = page => page.rows.map(row => row.map(g => g.text).join(''))

test('split JSON Lines stream clean words, not fields, escapes, or half an emoji', () => {
  const raw = '```jsonl\n{"action":"hug","text":"抱抱\\ud83e\\udd9d\\n我说\\"你好\\""}\n{"action":"dance","text":"跳舞！"}\n```'
  const expected = [{ action: 'hug', text: '抱抱🦝\n我说"你好"' }, { action: 'dance', text: '跳舞！' }]
  for (let i = 0; i <= raw.length; i++) {
    for (const [j, line] of decodeReply(raw.slice(0, i), false).entries()) {
      assert.equal(line.action, expected[j].action)
      assert(expected[j].text.startsWith(line.text))
      assert(line.text.isWellFormed())
    }
  }
  assert.deepEqual(decodeReply(raw, true), expected)
  assert.deepEqual(decodeReply(JSON.stringify(expected, null, 2), true), expected)
})

test('only the cosmetic allowlist can bind a gesture, including for nested code examples', () => {
  for (const action of ['__proto__', 'constructor', 'sleep', 'drag', 'confirm', 'exit', {}, null]) {
    assert.deepEqual(decodeReply(JSON.stringify({ action, text: '晚安' }), true), [{ action: 'reply', text: '晚安' }])
  }
  const text = '代码如下\n```json\n{"action":"dance","text":"例子"}\n```'
  assert.deepEqual(decodeReply(text, true), [{ action: 'reply', text }])
  assert.deepEqual(decodeReply(JSON.stringify({ action: 'think', text }), true), [{ action: 'think', text }])
  assert.deepEqual(format(text).at(-1), { style: 'block', text: '{"action":"dance","text":"例子"}\n' })
})

test('a model gesture never records a user interaction or goes back into conversation history', async t => {
  const requests = []
  const events = []
  const chat = new Chat(':memory:', async ({ messages }, emit) => {
    requests.push(messages)
    emit('{"action":"snack","text":"咔嚓')
    emit('！"}\n{"action":"giggle","text":"**还有吗**？"}')
  }, (progress, speech) => events.push({ progress, speech }))
  t.after(() => chat.close())
  chat.configure(connection)
  await chat.send('说句话')
  assert.match(requests[0][0].content, /"action".*"text"/)
  assert.deepEqual(events[1].progress.turn, { question: '说句话', answer: '咔嚓' })
  assert.deepEqual(events.at(-1).speech, { more: false, lines: [
    { action: 'snack', text: '咔嚓！' }, { action: 'giggle', text: '**还有吗**？' }
  ] })
  assert.deepEqual(chat.history(), [{ question: '说句话', answer: '咔嚓！\n**还有吗**？' }])
  await chat.send('然后呢？')
  assert.doesNotMatch(requests[1][0].content, /用户喂了你/)
  assert.equal(requests[1].at(-2).content, '咔嚓！\n**还有吗**？')
  chat.clear()
  assert.equal(events.at(-1).progress.activity, 'idle')
  assert.equal(events.at(-1).speech, undefined)
})

test('an incomplete envelope is never persisted or passed to the bubble as raw JSON', async t => {
  const chat = new Chat(':memory:', async (_, emit) => emit('{"action":"hug","text":"半'))
  t.after(() => chat.close())
  chat.configure(connection)
  await chat.send('说句话')
  assert.equal(chat.progress.activity, 'error')
  assert.equal(chat.progress.retry, '说句话')
  assert.deepEqual(chat.history(), [])
})

test('two-line pages preserve phrases and graphemes, cap the presentation and keep the full answer', async t => {
  const first = '分你半块干脆面，再给你一个**大大的拥抱**！'
  const text = '👨‍👩‍👧‍👦'.repeat(200)
  let speech
  const chat = new Chat(':memory:', async (_, emit) => emit(JSON.stringify([
    { action: 'hug', text: first }, { action: 'proud', text }
  ])), (_, data) => { speech = data })
  t.after(() => chat.close())
  chat.configure(connection)
  await chat.send('讲个故事')
  assert.equal(chat.history()[0].answer, first + '\n' + text)
  assert(speech.more)
  const { pages, more } = paginate(speech, () => 15)
  assert(more)
  assert.deepEqual(spoken(pages[0]), ['分你半块干脆面，', '再给你一个大大的拥抱！'])
  assert.equal(pages[0].rows[1][5].style, 'bold')
  assert.equal(pages[1].rows[0][0].text, '👨‍👩‍👧‍👦')
  assert.equal(pages[1].action, 'proud')
  const long = paginate({ lines: [{ action: 'dance', text: '哈'.repeat(300) }], more: false }, () => 15)
  assert.deepEqual(long.pages.map(p => p.action), ['dance', 'reply', 'reply', 'reply', 'reply'])
  assert(long.more)
})

test('expressive speech yields to manual actions and the mouth rests between words', () => {
  const pose = (state, dragging = false, preview, confirming = false) =>
    presentation(state, dragging, preview, 'done', confirming, 'hug').motion
  assert.equal(pose(initialState), 'hug')
  assert.equal(pose(initialState, true), 'drag')
  assert.equal(pose(initialState, false, 'dance'), 'dance')
  assert.equal(pose(reactTo(initialState, 'sleep')), 'sleep')
  assert.equal(pose(reactTo(initialState, 'feed')), 'snack')
  assert.equal(pose(initialState, false, undefined, true), 'confirm')
  assert.equal(sampleMotion('hug', 720, undefined, 0, 0).st.mouth, 0)
  assert(sampleMotion('hug', 720, undefined, 0, 1).st.mouth > 0)
})
