import { bandit, type PanelPage, type PetAction } from './bandit.mts'
import type { UpdateCommand, UpdateStatus } from './updates.mts'

export const desktopLabels = {
  show: `显示${bandit.nameZh}`,
  hide: `隐藏${bandit.nameZh}`,
  exit: '退出程序'
} as const

export const sheets = {
  feed:     { label: '投喂', title: '喂干脆面', options: ['一口', '两口', '三口'], counts: [1, 2, 3] },
  dance:    { label: '跳舞', title: '摆爪舞', options: ['5 秒', '15 秒', '30 秒'], counts: [1, 3, 6] },
  sleep:    { label: '打盹', title: '打个盹', options: ['睡到叫醒', '5 分钟', '15 分钟'], counts: [0, 5, 15] },
  wake:     { label: '叫醒', title: '睡醒了吗？', options: [`叫醒${bandit.nameZh}`], counts: [0] },
  settings: { label: '设置', title: '桌宠设置', options: [desktopLabels.hide, '回到右下角', '数据目录', desktopLabels.exit] }
} as const

export type Sheet = keyof typeof sheets
export type Shortcut = PanelPage | Sheet
export const shortcutLabels = {
  chat: '聊天', album: '动作簿', book: '小本子',
  feed: sheets.feed.label, dance: sheets.dance.label, sleep: sheets.sleep.label,
  wake: sheets.wake.label, settings: sheets.settings.label
} as const

export function isSheet(input: unknown): input is Sheet {
  return typeof input === 'string' && Object.hasOwn(sheets, input)
}

export function isPage(input: unknown): input is PanelPage {
  return input === 'chat' || input === 'album' || input === 'book'
}

export interface SheetBridge {
  kind: Sheet
  petHidden: boolean
  confirmExit: boolean
  software: boolean
  update(command: UpdateCommand): Promise<UpdateStatus>
  onUpdate(listener: (state: UpdateStatus) => void): () => void
  choose(index: number): void
}

export type Play = (action: PetAction, count?: number) => void
