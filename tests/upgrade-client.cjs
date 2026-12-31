// Included only in the synthetic old build, after the signed candidate was sealed.
// Drive the actual update UI. Only the download origin and confirmation dialog
// are substituted. No private signing key or production server is involved here.
const { app, BrowserWindow, dialog, Tray } = require('electron')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const { join, resolve } = require('node:path')
const fs = require('original-fs')
const assert = require('node:assert/strict')

const { UPGRADE_RELEASE: release, UPGRADE_REPORT: report, UPGRADE_MODE: mode } = process.env
if (!release || !report || process.env.DESKBANDIT_UPDATE_KEY || process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error('This test client requires the isolated Actions runner')
}

const manifest = JSON.parse(fs.readFileSync(join(release, 'manifest.json')))
const target = manifest[mode]
const base = '/BladeCore1998/DeskBandit/releases/'
const tag = base + 'download/v' + manifest.version + '/'
const assets = new Map([
  [base + 'latest/download/manifest.json', 'manifest.json'],
  [base + 'latest/download/manifest.sig', 'manifest.sig'],
  [tag + target.index, target.index],
  [tag + target.file, target.file]
])
let corrupt = true
let received = 0
let requests = 0
let confirmed = false
let menu

const server = createServer((req, res) => {
  const name = assets.get(req.url)
  if (!name || req.method !== 'GET') return res.writeHead(404).end()
  const path = join(release, name)
  if (name !== target.file) {
    const data = fs.readFileSync(path)
    if (corrupt && name === 'manifest.sig') data[0] ^= 1
    res.writeHead(200, { 'Content-Length': data.length })
    return res.end(data)
  }
  const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '')
  if (!match) return res.writeHead(416).end()
  const start = Number(match[1])
  const end = Number(match[2])
  if (end < start || end >= target.size) return res.writeHead(416).end()
  received += end - start + 1
  requests++
  res.writeHead(206, {
    'Content-Range': 'bytes ' + start + '-' + end + '/' + target.size,
    'Content-Length': end - start + 1
  })
  fs.createReadStream(path, { start, end }).pipe(res)
})

const fetch = global.fetch
global.fetch = (url, options) => {
  assert.equal(url.origin, 'https://github.com')
  assert(assets.has(url.pathname))
  return fetch('http://127.0.0.1:' + server.address().port + url.pathname, options)
}
const original = Tray.prototype.setContextMenu
Tray.prototype.setContextMenu = function (value) { menu = value; return original.call(this, value) }
dialog.showMessageBox = async options => {
  assert.equal(options.title, '重启升级', 'Unexpected prompt, including a request to download a full package')
  assert(!confirmed)
  confirmed = true
  return { response: 1 }
}
dialog.showErrorBox = (title, message) => {
  console.error(title, message)
  app.exit(1)
}

app.once('browser-window-created', (_, pet) => {
  pet.webContents.setAudioMuted(true)
  pet.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getVersion(), '0.0.1')
      assert.equal(resolve(app.getPath('userData')).toLowerCase(), resolve(process.env.UPGRADE_PROFILE).toLowerCase())
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      await wait(300)
      menu.items.find(item => item.label === '检查更新…').click()
      let sheet
      for (let i = 0; i < 300; i++) {
        sheet = BrowserWindow.getAllWindows().find(w => w !== pet && w.webContents.getURL() && !w.webContents.isLoading())
        if (sheet) break
        await wait(50)
      }
      assert(sheet, 'Update settings did not load')
      const invoke = action => sheet.webContents.executeJavaScript("window.banditSheet.update('" + action + "')")
      const rejected = await invoke('check')
      assert.equal(rejected.phase, 'failed', JSON.stringify(rejected))
      assert.match(rejected.message, /签名/)
      assert.equal(requests, 0)
      console.log(mode + ': invalid signature rejected before downloading any blocks')
      corrupt = false
      const plan = await invoke('check')
      assert.equal(plan.phase, 'planned', JSON.stringify(plan))
      assert.equal(plan.next, manifest.version)
      assert.equal(plan.full, false)
      assert(plan.bytes > 0 && plan.bytes < target.size * 0.8, 'Expected an incremental plan')
      const result = await invoke('download')
      assert.equal(result.phase, 'ready', JSON.stringify(result))
      assert.equal(received, plan.bytes)
      assert(requests > 0)
      server.close()
      const receipt = { mode, received, requests, total: target.size, version: plan.next }
      console.log(JSON.stringify(receipt))
      app.once('before-quit', () => {
        if (confirmed) fs.writeFileSync(report, JSON.stringify(receipt), { flag: 'wx' })
      })
      // app.quit() destroys the settings frame before its IPC reply can arrive.
      // The parent process still requires the receipt and verifies the new app.
      const exiting = once(app, 'before-quit').then(() => undefined)
      const state = await Promise.race([exiting, invoke('install')])
      if (state && state.phase !== 'installing') throw new Error('Restart did not start: ' + JSON.stringify(state))
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
})
