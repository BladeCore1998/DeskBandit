// Test entry point copied into an isolated packaged app by tests/release.mjs.
const { app, BrowserWindow, Tray, dialog } = require('electron')
const fs = require('original-fs')
const { dirname, join } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const meta = require('./package.json')
const root = dirname(process.execPath)
const installed = meta.deskBanditMode === 'installed'
const release = process.env.DESKBANDIT_TEST_RELEASE
const version = meta.version
const profile = join(root, 'Roaming')
fs.mkdirSync(profile)
app.setPath('appData', profile)
app.setAsDefaultProtocolClient = () => true
app.getVersion = () => '0.0.1'
const target = JSON.parse(fs.readFileSync(join(release, 'manifest.json')))[meta.deskBanditMode]
let menu
const original = Tray.prototype.setContextMenu
Tray.prototype.setContextMenu = function (value) { menu = value; return original.call(this, value) }
let received = 0
let confirmations = 0
dialog.showMessageBox = async options => {
  assert.match(options.message, /完整更新包/)
  return { response: confirmations++ }
}
global.fetch = async (url, { headers }) => {
  assert.equal(url.hostname, 'github.com')
  const name = url.pathname.split('/').at(-1)
  const path = join(release, name)
  if (name !== target.file) {
    assert(['manifest.json', 'manifest.sig', target.index].includes(name))
    return new Response(fs.readFileSync(path))
  }
  const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.get('range'))
  const data = Buffer.alloc(Number(end) - Number(start) + 1)
  const fd = fs.openSync(path, 'r')
  try { assert.equal(fs.readSync(fd, data, 0, data.length, Number(start)), data.length) }
  finally { fs.closeSync(fd) }
  received += data.length
  return new Response(data, { status: 206, headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + target.size } })
}
app.once('browser-window-created', (_, win) => {
  win.webContents.setAudioMuted(true)
  win.once('show', async () => {
    try {
      if (!installed) {
        // Restore a physical ASAR at the original path, changing only its last byte.
        const path = join(root, 'resources', 'app.asar')
        const data = fs.readFileSync(join(root, 'resources', 'subject.asar'))
        data[data.length - 1] ^= 1
        fs.writeFileSync(path, data)
      }
      menu.items.find(item => item.label === '检查更新…').click()
      let sheet
      while (!(sheet = BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible()))) await wait(30)
      const invoke = cmd => sheet.webContents.executeJavaScript("window.banditSheet.update('" + cmd + "')")
      assert.equal((await invoke('status')).phase, 'idle')
      assert.equal((await invoke('auto')).automatic, false)
      const planned = await invoke('check')
      assert.equal(planned.phase, 'planned', JSON.stringify(planned))
      assert.equal(planned.next, version)
      assert.equal(planned.full, installed)
      if (installed) {
        assert.equal((await invoke('download')).phase, 'planned')
        assert.equal(received, 0, 'Declining a full download must not fetch the payload')
      }
      const ready = await invoke('download')
      assert.equal(ready.phase, 'ready', JSON.stringify(ready))
      assert.equal(received, planned.bytes)
      assert.equal(confirmations, installed ? 2 : 0)
      assert(await sheet.webContents.executeJavaScript("document.querySelector('.software').innerText.includes('重启升级')"))
      console.log('Verified ' + meta.deskBanditMode + ' update UI, signed check and download (' + received + ' bytes)')
      app.exit(0)
    } catch (e) { console.error(e); app.exit(1) }
  })
})
require('../subject.asar/out/main/index.js')
