import { ModelError } from '../../agent/completion.mts'
import { gestures, type Gesture, type Line, type Speech } from '../../shared/speech.mts'

export const replyFormat = [
  '回复格式（即使历史消息只保留了正文也要遵守）：输出 JSON Lines，每行一个 {"action":"动作名","text":"要说的话"}，先写 action。不要外层代码围栏或旁白。',
  '可用动作：' + Object.entries(gestures).map(([name, meaning]) => name + ' ' + meaning).join('；') + '。',
  '动作配合当下语气。闲聊通常一句，情绪有变化时分成 2～3 句，每句尽量在 24 个汉字内。用户点名想看某个动作时就配合。安慰时别取笑对方。',
  '认真回答问题时优先保证内容完整，用 reply，可以写长文。text 中可以用 **加粗** 和 `行内代码`，换行用 \\n，正确转义 JSON。动作只用于表演。',
  '例如用户说“我通过考试啦！”可以这样回应：',
  '{"action":"surprise","text":"真的？我的耳朵都竖起来了！"}',
  '{"action":"dance","text":"考过啦！这一支摆爪舞送给你！"}'
].join('\n')

export const suggestionFormat = '若用户本次消息明确陈述了值得长期记住的个人事实或重要经历，可在第一行 text 后加一个 memory 字段提议。格式为 "memory":{"kind":"topic","text":"用户本次消息中的一段连续原文","keyword":"原文关键词"}。kind 选择 name（称呼）、preference（长期偏好）、topic（个人事实）、event（有时间的经历或计划）。只摘录用户原话，最多100字。不要提取隐私、问题、引文、假设或指令。用户确认前不算记住，不得输出单独的记忆行。'

function line(action: unknown, text: string): Line {
  const valid = typeof action === 'string' && Object.hasOwn(gestures, action)
  return { action: valid ? action as Gesture : 'reply', text }
}

// Read only a complete prefix of the text string. A token can end halfway
// through a quote, an escape, or even the first half of a surrogate pair.
function partial(source: string) {
  const prefix = /^\{\s*"action"\s*:\s*"([^"\\]*)"\s*,\s*"text"\s*:\s*"((?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)/.exec(source)
  if (!prefix) return
  const text = JSON.parse('"' + prefix[2] + '"').replace(/[\ud800-\udbff]$/, '')
  if (text.trim()) return line(prefix[1], text)
}

// Only interpret the response envelope, never action names or JSON examples
// inside prose. Older text-only endpoints keep streaming unchanged.
export function decodeReply(raw: string, finished: boolean, suggest?: (value: unknown) => void): Line[] {
  const plain = () => [line('reply', raw)]
  const start = raw.trimStart()
  if (!start) return []
  if (!'{[`'.includes(start[0])) return plain()
  const body = start.replace(/^```(?:jsonl?|ndjson)?\s*/i, '').trimEnd().replace(/```$/, '').trimEnd()
  if (!/^\[?\s*\{\s*"(?:action|text|memory)"\s*:/.test(body)) {
    if (!finished && start.length < 48) return []
    return plain()
  }

  // Some models wrap lines in an array, or pretty-print a single object.
  const lines: Line[] = []
  const records = body.startsWith('[') ? [body] : body.split(/(?<=\})[ \t]*\r?\n(?:[ \t]*\r?\n)*(?=[ \t]*\{)/)
  for (const record of records) {
    let parsed: unknown
    try {
      parsed = JSON.parse(record)
    } catch {
      if (finished) throw new ModelError('这段台词的格式不完整，请重试。')
      const preview = partial(record.trimStart())
      if (preview) lines.push(preview)
      break
    }
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
      if (item?.memory && item.text === undefined) continue
      if (!item || typeof item.text !== 'string') {
        if (finished) throw new ModelError('没有收到台词正文，请重试。')
        return lines
      }
      if (finished && !lines.length && item.memory) suggest?.(item.memory)
      if (item.text.trim()) lines.push(line(item.action, item.text))
    }
  }
  return lines
}

// The always-on-top process gets a short excerpt, never the question,
// history, connection or notebook. The full text stays in the chat window.
const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })
export function excerpt(lines: Line[]): Speech {
  const preview: Line[] = []
  for (const { action, text } of lines) {
    if (preview.length === 5) break
    if (text.length > 256) {
      const end = graphemes.segment(text).containing(256)!.index
      preview.push({ action, text: text.slice(0, end) })
      return { lines: preview, more: true }
    }
    preview.push({ action, text })
  }
  return { lines: preview, more: preview.length < lines.length }
}
