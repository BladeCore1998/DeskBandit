import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, shell, Tray,
  type IpcMainEvent, type IpcMainInvokeEvent, type Point
} from 'electron'
import { join } from 'node:path'
import { bandit, channels, petActions } from '../shared/bandit.mts'
import { desktopLabels, isPage, isSheet, sheets, type Sheet } from '../shared/shortcuts.mts'
import { chatChannels, type ChatPage } from '../shared/chat.mts'
import { invitationFromArgs, type RoomInvitation } from '../shared/room-invite.mts'
import { isPreview, isTravel, motions, walkAt, type Travel } from '../shared/motions.mts'
import { besidePet, defaultPosition, edgeAt, keepOnScreen, size, walkRoute } from './position.mts'
import { attachChat } from './agent/controller'
import { roomAlerts } from './room-alerts'
import { prepareProfile, profilePaths, readDistribution } from './profile.mts'
import { acknowledgeUpdate, updates } from './update/controller'
import { updateChannels, type UpdateCommand } from '../shared/updates.mts'
import type { Distribution } from './profile.mts'

app.setName('DeskBandit')
const title = `DeskBandit · ${bandit.name}（${bandit.nameZh}）`

const preferences = {
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false
}

async function loadWindow(win: BrowserWindow) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  win.webContents.session.setPermissionCheckHandler(() => false)
  const devURL = process.env.ELECTRON_RENDERER_URL
  if (import.meta.env.DEV && devURL) await win.loadURL(devURL)
  else await win.loadFile(join(__dirname, '../renderer/index.html'))
}

// The renderer pulls the invitation after subscribing, including on cold start.
// Keep the link out of renderer arguments, the page URL and application logs.
let pendingInvitation: RoomInvitation | undefined
let activate: (() => void) | undefined

async function launch(edition: string, mode: Distribution) {
  const icon = nativeImage.createFromPath(join(__dirname, '../../resources/deskbandit.png'))
  const win = new BrowserWindow({
    title,
    icon,
    ...size,
    ...defaultPosition(screen.getPrimaryDisplay().workArea),
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: preferences
  })

  const trayIcon = icon.resize({ width: 32, height: 32 })
  const tray = new Tray(trayIcon)
  tray.setToolTip(title)
  let panel: BrowserWindow | undefined
  let quitting = false
  app.on('before-quit', () => { quitting = true })
  const alerts = roomAlerts(tray, trayIcon, title, () => panel)
  const { observe, leaveRoom, inRoom, busy } = attachChat(win, () => panel, alerts)
  function openChat(page: ChatPage = 'chat') {
    if (panel) {
      // Focusing a shortcut can precede the renderer hiding the room log.
      if (page === 'book' || page === 'album') alerts.setVisible(false)
      panel.webContents.send(chatChannels.page, page)
      if (panel.isMinimized()) panel.restore()
      panel.show()
      panel.focus()
      return
    }
    const pet = win.getBounds()
    const area = screen.getDisplayMatching(pet).workArea
    const bounds = besidePet(pet, area, 400, 560)
    const chat = new BrowserWindow({
      title: `和${bandit.nameZh}聊天`, icon, ...bounds,
      minWidth: Math.min(340, bounds.width), minHeight: Math.min(420, bounds.height),
      backgroundColor: '#fffbf2', frame: false, show: false, maximizable: false,
      webPreferences: { ...preferences, additionalArguments: ['--deskbandit-page=' + page] }
    })
    panel = chat
    chat.on('close', event => {
      if (quitting || !inRoom()) return
      event.preventDefault()
      chat.hide()
    })
    chat.on('focus', alerts.acknowledge)
    chat.on('restore', alerts.acknowledge)
    chat.webContents.on('render-process-gone', leaveRoom)
    chat.webContents.on('did-start-loading', leaveRoom)
    chat.once('closed', () => {
      leaveRoom()
      pendingInvitation = undefined
      panel = undefined
      if (!win.isDestroyed()) win.webContents.send(channels.confirming, false)
    })
    void loadWindow(chat).then(() => {
      if (!chat.isDestroyed()) chat.show()
    }).catch(() => {
      if (!chat.isDestroyed()) chat.destroy()
      console.error(`无法打开${bandit.nameZh}的对话窗口。`)
    })
  }

  let sheet: { window: BrowserWindow; kind: Sheet; petHidden: boolean } | undefined
  let dragOffset: Point | null = null
  let route: { origin: Point; travel: Travel; last: Point } | undefined
  let dragged = false

  function moveTo(point: Point) {
    // On fractional Windows scaling, setPosition can reuse an outward-rounded
    // window size on every move. Always supply the original size in DIPs.
    win.setBounds({ x: point.x, y: point.y, ...size })
  }

  function resetPosition() {
    route = undefined
    moveTo(defaultPosition(screen.getPrimaryDisplay().workArea))
    showPet()
  }

  function showPet() {
    win.showInactive()
  }

  function hidePet() {
    route = undefined
    sheet?.window.close()
    win.hide()
  }

  function showShortcuts() {
    win.show()
    win.webContents.send(channels.shortcuts)
  }

  function openSheet(kind: Sheet, { confirmExit = false, software = false } = {}) {
    route = undefined
    sheet?.window.close()
    const petHidden = !win.isVisible()
    const additionalArguments = ['--deskbandit-sheet=' + kind]
    if (petHidden) additionalArguments.push('--deskbandit-pet-hidden')
    if (confirmExit) additionalArguments.push('--deskbandit-confirm-exit')
    if (software) additionalArguments.push('--deskbandit-software')
    const pet = win.getBounds()
    const area = screen.getDisplayMatching(pet).workArea
    const popup = new BrowserWindow({
      title: (confirmExit ? desktopLabels.exit : sheets[kind].title) + ' · ' + edition, icon, parent: win,
      ...besidePet(pet, area, 302, kind === 'settings' && !confirmExit ? 332 : 256),
      alwaysOnTop: true, skipTaskbar: true, transparent: true, hasShadow: false,
      frame: false, resizable: false, show: false, fullscreenable: false,
      webPreferences: { ...preferences, additionalArguments }
    })
    sheet = { window: popup, kind, petHidden }
    win.webContents.send(channels.sheetOpen, true)
    popup.once('closed', () => {
      if (sheet?.window === popup) sheet = undefined
      if (!sheet && !win.isDestroyed()) win.webContents.send(channels.sheetOpen, false)
    })
    popup.once('blur', () => { if (sheet?.window === popup && !popup.isDestroyed()) popup.close() })
    void loadWindow(popup).then(() => {
      if (sheet?.window === popup && !popup.isDestroyed()) popup.show()
    }).catch(() => {
      if (!popup.isDestroyed()) popup.destroy()
      console.error(`无法打开${bandit.nameZh}的互动窗口。`)
    })
  }

  function trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
    return !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
  }

  // Only the painted character should intercept mouse clicks on Windows and macOS.
  const canForward = process.platform === 'win32' || process.platform === 'darwin'
  let recheckCursor = false
  if (canForward) win.setIgnoreMouseEvents(true, { forward: true })
  ipcMain.on(channels.interactive, (event, value) => {
    if (!canForward || !trusted(event) || typeof value !== 'boolean') return
    if (value) win.setIgnoreMouseEvents(false)
    else win.setIgnoreMouseEvents(true, { forward: true })
    // A delayed forwarded move can disagree with the most recent sample.
    recheckCursor = true
  })
  // Windows can stop forwarding mousemove while another app has focus.
  // Keep the fast native path, but also check the cursor in desktop DIPs.
  if (process.platform === 'win32') {
    let timer: NodeJS.Timeout | undefined
    let last: Point | null = null
    function sampleCursor() {
      if (dragOffset) return
      const cursor = screen.getCursorScreenPoint()
      const bounds = win.getContentBounds()
      const x = cursor.x - bounds.x
      const y = cursor.y - bounds.y
      if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) {
        if (!last) return
        last = null
      } else {
        if (!recheckCursor && last?.x === x && last.y === y) return
        last = { x, y }
      }
      recheckCursor = false
      // Only send local positions or a single leave, never desktop coordinates.
      win.webContents.send(channels.cursor, last)
    }
    function stopSampling() {
      clearInterval(timer)
      timer = undefined
      last = null
    }
    win.on('show', () => {
      timer ??= setInterval(sampleCursor, 16)
    })
    win.on('hide', stopSampling)
    win.on('closed', stopSampling)
  }
  ipcMain.on(channels.sheet, (event, kind) => {
    if (trusted(event) && isSheet(kind)) openSheet(kind)
  })
  ipcMain.on(channels.choose, async (event, index) => {
    if (!sheet || sheet.window.isDestroyed() || event.sender !== sheet.window.webContents ||
      event.senderFrame !== event.sender.mainFrame) return
    const { window: popup, kind, petHidden } = sheet
    if (!Number.isInteger(index) || index < 0 || index >= sheets[kind].options.length) return
    sheet = undefined
    popup.close()
    if (kind !== 'settings') {
      win.webContents.send(channels.action, kind, sheets[kind].counts[index])
      return
    }
    if (index === 0) return petHidden ? showPet() : hidePet()
    if (index === 1) resetPosition()
    if (index === 2) {
      const folder = app.getPath('userData')
      const error = await shell.openPath(folder)
      if (error) dialog.showErrorBox('无法打开数据目录', folder + '\n' + error)
    }
    if (index === 3) app.quit()
  })
  ipcMain.on(channels.chat, (event, page) => {
    if (trusted(event)) openChat(isPage(page) ? page : 'chat')
  })
  function fromPanel(event: IpcMainEvent | IpcMainInvokeEvent) {
    return panel && !panel.isDestroyed() && event.sender === panel.webContents &&
      event.senderFrame === panel.webContents.mainFrame
  }
  ipcMain.on(chatChannels.minimize, event => {
    if (fromPanel(event)) panel?.minimize()
  })
  ipcMain.on(chatChannels.close, event => {
    if (fromPanel(event)) panel?.close()
  })
  ipcMain.on(chatChannels.roomVisible, (event, visible) => {
    if (fromPanel(event) && typeof visible === 'boolean') alerts.setVisible(visible)
  })
  ipcMain.handle(chatChannels.takeInvitation, (event: IpcMainInvokeEvent) => {
    if (!fromPanel(event)) return
    const invitation = pendingInvitation
    pendingInvitation = undefined
    return invitation
  })
  ipcMain.on(chatChannels.preview, (event, motion) => {
    if (!fromPanel(event) || (motion !== 'dialogue' && !isPreview(motion))) return
    if (!win.isVisible() && motion !== 'idle') showPet()
    win.webContents.send(channels.preview, motion)
  })
  ipcMain.on(channels.previewState, (event, motion) => {
    if (!trusted(event) || !panel || panel.isDestroyed()) return
    if (motion === 'dialogue' || isPreview(motion)) panel.webContents.send(channels.previewState, motion)
  })
  ipcMain.on(chatChannels.confirming, (event, waiting) => {
    if (fromPanel(event) && typeof waiting === 'boolean') win.webContents.send(channels.confirming, waiting)
  })
  ipcMain.on(channels.observed, (event, action) => {
    if (trusted(event) && petActions.includes(action)) observe(action)
  })
  function checkEdge() {
    const pet = win.getBounds()
    const edge = edgeAt(pet, screen.getDisplayMatching(pet).workArea)
    if (edge) win.webContents.send(channels.edge, edge)
  }

  // The renderer supplies only a gait and clip frame. Keep the screen coordinates,
  // travel limits and the original anchor here, independent of DPI rounding.
  ipcMain.handle(channels.beginWalk, (event, motion) => {
    if (!trusted(event) || !isTravel(motion) || dragOffset || sheet || !win.isVisible()) return { dx: 0, dy: 0 }
    const origin = win.getBounds()
    const area = screen.getDisplayMatching(origin).workArea
    const travel = walkRoute(origin, area, motion, panel?.isVisible() ? panel.getBounds() : undefined)
    route = { origin, travel, last: origin }
    return travel
  })
  ipcMain.on(channels.walk, (event, frame) => {
    if (!trusted(event) || !route) return
    if (frame === null) {
      route = undefined
      return
    }
    if (!Number.isInteger(frame) || frame < 0 || frame >= motions.walk.frames) return
    const { origin, travel, last } = route
    const { offset } = walkAt(frame)
    const x = origin.x + Math.round(travel.dx * offset)
    const y = origin.y + Math.round(travel.dy * offset)
    if (x !== last.x || y !== last.y) {
      route.last = { x, y }
      moveTo(route.last)
    }
    if (offset === 1) {
      route = undefined
      checkEdge()
    }
  })
  ipcMain.on(channels.drag, (event, phase) => {
    if (!trusted(event)) return
    // Use desktop DIPs for the entire drag, even across mixed-DPI displays.
    const cursor = screen.getCursorScreenPoint()
    if (phase === 'start') {
      route = undefined
      dragged = false
      const [x, y] = win.getPosition()
      dragOffset = { x: cursor.x - x, y: cursor.y - y }
    } else if (phase === 'move' && dragOffset) {
      dragged = true
      moveTo({ x: cursor.x - dragOffset.x, y: cursor.y - dragOffset.y })
    } else if (phase === 'end' && dragOffset) {
      dragOffset = null
      const [x, y] = win.getPosition()
      moveTo(keepOnScreen({ x, y }, screen.getDisplayNearestPoint(cursor).workArea))
      if (dragged) checkEdge()
    }
  })

  let lastPhase = ''
  const updater = updates(mode, state => {
    if (sheet?.kind === 'settings' && !sheet.window.isDestroyed()) {
      sheet.window.webContents.send(updateChannels.status, state)
    }
    if (lastPhase !== state.phase && !quitting && !tray.isDestroyed()) {
      lastPhase = state.phase
      updateTrayMenu()
    }
  }, busy)
  ipcMain.handle(updateChannels.command, (event, command: UpdateCommand) => {
    if (sheet?.kind !== 'settings' || sheet.window.isDestroyed() || event.sender !== sheet.window.webContents ||
        event.senderFrame !== event.sender.mainFrame) return
    return updater.command(command)
  })
  function updateTrayMenu() {
    const state = updater.status()
    tray.setContextMenu(Menu.buildFromTemplate([
      win.isVisible()
        ? { label: desktopLabels.hide, click: hidePet }
        : { label: desktopLabels.show, click: showPet },
      { label: '展开快捷按钮', click: showShortcuts },
      { label: sheets.settings.label, click: () => openSheet('settings') },
      { label: state.phase === 'ready' ? '重启升级…' : state.next && state.phase !== 'failed'
        ? '软件更新 · ' + state.next : '检查更新…', click: () => openSheet('settings', { software: true }) },
      { type: 'separator' },
      { label: desktopLabels.exit, click: () => openSheet('settings', { confirmExit: true }) }
    ]))
  }
  updateTrayMenu()
  win.on('show', updateTrayMenu)
  win.on('hide', updateTrayMenu)
  tray.on('click', showPet)
  tray.on('double-click', () => openChat('room'))
  app.on('activate', showPet)
  screen.on('display-removed', resetPosition)
  win.on('closed', () => {
    alerts.clear()
    tray.destroy()
    app.quit()
  })

  await loadWindow(win)
  resetPosition()
  activate = () => {
    if (!pendingInvitation) return showPet()
    if (!panel) return openChat()
    if (panel.isMinimized()) panel.restore()
    panel.show()
    panel.focus()
    panel.webContents.send(chatChannels.invitation)
  }
  if (pendingInvitation) activate()
}

async function start() {
  const appDir = app.getAppPath()
  const mode = app.isPackaged ? readDistribution(appDir) : 'portable'
  const project = app.isPackaged ? undefined : process.env.DESKBANDIT_TEST_ROOT || appDir
  const paths = profilePaths(mode, process.execPath, app.getPath('appData'), project)
  const edition = mode === 'portable' ? '便携版' : '安装版'
  try {
    prepareProfile(paths)
    // Both the instance lock and Chromium must see the chosen profile on first use.
    app.setPath('userData', paths.root)
    app.setPath('sessionData', paths.session)
    app.setPath('crashDumps', paths.crashes)
    app.setAppLogsPath(paths.logs)
  } catch {
    const hint = mode === 'portable' ? '请把整个便携版文件夹放到可写的位置，并检查剩余空间。' : '请检查用户目录权限和剩余空间。'
    throw new Error(`${edition}无法写入数据目录。\n${paths.root}\n${hint}`)
  }
  if (!app.requestSingleInstanceLock()) return app.quit()
  pendingInvitation = invitationFromArgs(process.argv)
  app.on('second-instance', (_event, args) => {
    pendingInvitation = invitationFromArgs(args) ?? pendingInvitation
    activate?.()
  })
  await app.whenReady()
  if (process.platform === 'win32' && !process.env.TEST_MODE && !process.env.DESKBANDIT_TEST_ROOT) {
    // Portable builds can move. Bind the handler to the currently launched EXE.
    if (app.isPackaged) app.setAsDefaultProtocolClient('deskbandit', process.execPath, ['--'])
    else if (process.defaultApp && !import.meta.env.DEV) {
      app.setAsDefaultProtocolClient('deskbandit', process.execPath, [appDir, '--'])
    }
  }
  await launch(edition, mode)
  await acknowledgeUpdate(mode)
}

void start().catch(error => {
  dialog.showErrorBox('DeskBandit 无法启动', String(error.message ?? error))
  app.exit(1)
})
