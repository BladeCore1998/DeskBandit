import type { Gesture, Speech } from '../../shared/speech.mts'

type Style = 'plain' | 'bold' | 'code' | 'block'
interface Span { text: string; style: Style }

// Text nodes only. In particular, model-provided HTML, images and links
// have no special meaning in either window.
export function format(text: string) {
  const spans: Span[] = []
  let start = 0
  for (const match of text.matchAll(/```(?:[\w.+#-]*\r?\n)?([\s\S]*?)```|`([^`\n]+)`|\*\*([^*\n]+)\*\*/g)) {
    const [raw, block, code, bold] = match
    const at = match.index!
    if (at > start) spans.push({ text: text.slice(start, at), style: 'plain' })
    spans.push({ text: block ?? code ?? bold, style: block !== undefined ? 'block' : code ? 'code' : 'bold' })
    start = at + raw.length
  }
  if (start < text.length) spans.push({ text: text.slice(start), style: 'plain' })
  return spans
}

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })
export interface Page {
  action: Gesture
  rows: Span[][]
  source?: string
}

// Lay out whole graphemes before revealing them. Reserve room for the arrow
// and allow two lines of text without moving the pet's feet.
export function paginate(speech: Speech, measure: (glyph: string) => number) {
  const pages: Page[] = []
  for (const { action, text } of speech.lines) {
    const glyphs = format(text).flatMap(({ text, style }) =>
      Array.from(graphemes.segment(text.replace(/\s+/g, ' ')), g => ({ text: g.segment, style })))
    let start = 0
    let motion = action
    while (start < glyphs.length) {
      const rows: Span[][] = []
      while (rows.length < 2 && start < glyphs.length) {
        if (glyphs[start].text === ' ') { start++; continue }
        let end = start
        let width = 0
        let pause = start
        while (end < glyphs.length) {
          const letter = glyphs[end].text
          width += measure(letter)
          if (width > 211 && end > start) break
          end++
          if (width >= 100 && /[ ，。？！、：；…,.!?]/.test(letter)) pause = end
        }
        if (end < glyphs.length) {
          if (pause > start) end = pause
          if (end > start + 1 && /^[，。？！、：；…,.!?）”」]/.test(glyphs[end].text)) end--
        }
        rows.push(glyphs.slice(start, end))
        start = end
      }
      if (!rows.length) break
      if (pages.length === 5) return { pages, more: true }
      pages.push({ action: motion, rows, source: speech.source })
      motion = 'reply'
    }
  }
  return { pages, more: speech.more }
}
