import type { CSSProperties } from 'react'
import { bandit } from '../../shared/bandit.mts'
import { shortcutLabels, type Shortcut } from '../../shared/shortcuts.mts'
import { Charm } from './Charm'
import './shortcuts.css'

interface Props {
  sleeping: boolean
  onChoose(item: Shortcut): void
}

// The arc lives entirely within the original 296 × 302 pet window. The lower
// charms lift out of the way of the curled tail when Bandit is asleep.
export function Shortcuts({ sleeping, onChoose }: Props) {
  const positions: [Shortcut, number, number, number][] = [
    ['chat', 0, 37, 0],
    ['book', -73, sleeping ? 44 : 58, 1],
    ['album', 73, sleeping ? 44 : 58, 1],
    ['feed', -109, sleeping ? 106 : 134, 2],
    ['dance', 109, sleeping ? 106 : 134, 2],
    [sleeping ? 'wake' : 'sleep', sleeping ? -114 : -106, sleeping ? 174 : 222, 3],
    ['settings', sleeping ? 114 : 106, sleeping ? 174 : 222, 3]
  ]
  return <nav className="shortcuts-arc" aria-label={`${bandit.nameZh}的快捷操作`}>
    {positions.map(([key, x, y, order]) =>
      <button key={key} type="button" data-hit="" className="charm-button" data-tool={key}
        style={{ '--x': x + 'px', '--y': y + 'px', '--delay': order * 36 + 'ms' } as CSSProperties}
        aria-label={shortcutLabels[key]} onClick={() => onChoose(key)}>
        <span className="charm-disc"><Charm name={key}/></span>
        <span className="charm-name">{shortcutLabels[key]}</span>
      </button>
    )}
  </nav>
}
