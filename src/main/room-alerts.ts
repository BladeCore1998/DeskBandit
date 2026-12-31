import { nativeImage, type BrowserWindow, type NativeImage, type Tray } from 'electron'

export function roomAlerts(tray: Tray, icon: NativeImage, title: string, getPanel: () => BrowserWindow | undefined) {
  // Dim all four premultiplied channels so the tray target stays visible between flashes.
  const pixels = icon.toBitmap()
  for (let i = 0; i < pixels.length; i++) pixels[i] >>= 2
  const dim = nativeImage.createFromBitmap(pixels, icon.getSize())
  let timer: NodeJS.Timeout | undefined
  let viewing = false

  function reading(panel: BrowserWindow) {
    return viewing && panel.isVisible() && !panel.isMinimized() && panel.isFocused()
  }

  function clear() {
    if (!timer) return
    clearInterval(timer)
    timer = undefined
    const panel = getPanel()
    if (panel && !panel.isDestroyed()) panel.flashFrame(false)
    if (!tray.isDestroyed()) {
      tray.setImage(icon)
      tray.setToolTip(title)
    }
  }

  function acknowledge() {
    const panel = getPanel()
    if (panel && !panel.isDestroyed() && reading(panel)) clear()
  }

  function message() {
    const panel = getPanel()
    if (!panel || panel.isDestroyed() || tray.isDestroyed() || timer || reading(panel)) return
    if (panel.isVisible() || panel.isMinimized()) panel.flashFrame(true)
    tray.setToolTip('群聊有新消息，双击打开')
    let bright = false
    tray.setImage(dim)
    timer = setInterval(() => {
      bright = !bright
      tray.setImage(bright ? icon : dim)
    }, 600)
  }

  function setVisible(visible: boolean) {
    viewing = visible
    acknowledge()
  }

  return { message, clear, acknowledge, setVisible }
}
