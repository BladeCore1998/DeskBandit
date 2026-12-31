import type { ChatBridge } from '../../shared/chat.mts'

const icons = {
  copy: 'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  check: 'm4 12 5 5L20 6',
  chevron: 'm6 9 6 6 6-6',
  link: 'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 14a4.5 4.5 0 0 0 8 0M8.5 9v1M15.5 9v1',
  spark: 'M10 4Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v6m-3-3h6',
  eye: 'M2 12Q12-4 22 12 12 28 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  hide: 'M3 3l18 18m-3-5 4-4Q15 2 9 5M5 8l-3 4q7 10 14 7',
  enter: 'M4 12h16m-7-7 7 7-7 7',
  room: 'M1 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M8 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8-7a3.5 3.5 0 0 1 0 7m2 3a5 5 0 0 1 5 5v2',
  paw: 'M6 15c1-2 3-5 6-5s5 3 6 5c2 4 0 6-3 5l-3-1-3 1c-3 1-5-1-3-5ZM4 7a1.7 2.3 0 1 0 .01 0ZM9 3a1.7 2.3 0 1 0 .01 0ZM15 3a1.7 2.3 0 1 0 .01 0ZM20 7a1.7 2.3 0 1 0 .01 0Z',
  book: 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 16a2 2 0 0 1 2-2h13M9 3v8l3-2 3 2V3',
  minimize: 'M5 12h14',
  close: 'M6 6l12 12M6 18L18 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  settings: 'M4 7h5m4 0h7M4 17h10m4 0h2M13 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  clear: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  send: 'M12 20V4m-7 7 7-7 7 7',
  replay: 'M4 11a8 8 0 1 1 2 6M4 5v6h6m1-2 5 3-5 3Z',
  stop: 'M6 6h12v12H6z'
}
export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill={name === 'stop' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]}/>
  </svg>
}

export function WindowControls({ chat, inRoom }: { chat: ChatBridge; inRoom: boolean }) {
  return <>
    <button aria-label="最小化" title="最小化" onClick={() => chat.minimize()}><Icon name="minimize"/></button>
    <button aria-label="关闭" title={inRoom ? '隐藏到托盘，保持群聊在线' : '关闭'}
      onClick={() => chat.close()}><Icon name="close"/></button>
  </>
}
