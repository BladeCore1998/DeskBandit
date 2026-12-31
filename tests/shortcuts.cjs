const { app, BrowserWindow, screen } = require('electron')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = async function verifyShortcuts(win, {profile, until, motion, sound, clickTray}) {
  const page = win.webContents
  const run = code => page.executeJavaScript(code)
  const opened = () => BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible())
  const count = () => run("document.querySelectorAll('.charm-button').length")
  const original = win.getBounds()
  async function capture(window, key) {
    if (!process.env.DESKBANDIT_PREVIEW) return
    await delay(480)
    await until(async () => {
      const png = (await window.webContents.capturePage()).toPNG()
      if (png.length < 10000) return false
      writeFileSync(join(profile, 'arc-' + key + '.png'), png)
      return true
    }, 'Missing screenshot ' + key)
  }
  // A button can destroy its own renderer before executeJavaScript returns.
  // Query its position first, then send the click from the main process.
  async function clickButton(contents, selector) {
    const center = await contents.executeJavaScript(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}
    })()`)
    assert.ok(center, 'Button disappeared before click: ' + selector)
    contents.sendInputEvent({type:'mouseMove', ...center})
    await delay(70)
    for (const type of ['mouseDown','mouseUp']) {
      contents.sendInputEvent({type, ...center, button:'left', clickCount:1})
    }
  }
  async function choose(key) {
    if (!await count()) {
      await run("document.querySelector('.pet').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    }
    await until(async () => await count() === 7, 'Missing shortcuts for ' + key)
    await delay(460)
    await clickButton(page, `[data-tool="${key}"]`)
    await until(opened, 'Expected a window for ' + key)
    await until(async () => !await count(), 'Shortcuts should collapse after selection')
    const popup = opened()
    const invoke = async code => {
      try {
        return await popup.webContents.executeJavaScript(code)
      } catch (error) {
        throw new Error('Failed in ' + key + ' window: ' + code, { cause: error })
      }
    }
    if (['chat','book','album'].includes(key)) {
      const selector = {chat: '.setup', book: '.notebook', album: '.album'}[key]
      await until(() => invoke(`!!document.querySelector('${selector}')`), 'Expected ' + key)
    } else {
      await until(() => invoke(`!!document.querySelector('.sheet-${key}')`), 'Expected ' + key)
      assert(await invoke("!window.banditChat && !window.deskBandit && !!window.banditSheet"))
      assert(await invoke('document.documentElement.scrollHeight <= innerHeight + 1'))
      if (key === 'dance') assert.equal(await invoke("document.querySelector('.sheet-scene span').innerText"), '每轮 5 秒')
      await capture(popup, key)
    }
    return invoke
  }
  const closed = () => until(() => !opened(), 'Expected the popup to close')
  // The previous test interrupts a sleep preview. The motion name changes
  // immediately, but the animated head and torso still need to rise.
  await motion(win, 'idle')
  await delay(680)
  await run("window.dispatchEvent(new MouseEvent('mousemove',{clientX:4,clientY:5}))")
  // Keep the native cursor sampler and synthetic events in sync; otherwise
  // a real cursor outside the window immediately cancels the simulated hover.
  const cursor = screen.getCursorScreenPoint
  try {
    screen.getCursorScreenPoint = () => ({ x: original.x + 148, y: original.y + 156 })
    page.sendInputEvent({type:'mouseMove', x:148, y:156})
    await until(async () => await count() === 7, 'Hover should expand seven buttons')
  } finally { screen.getCursorScreenPoint = cursor }
  await delay(480)
  assert.deepEqual(win.getBounds(), original)
  assert(await run(`[...document.querySelectorAll('.charm-button')].every(el => {
    const r = el.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
  })`))
  await capture(win, 'open')
  for (const x of [94, 87, 80, 73]) {
    page.sendInputEvent({type:'mouseMove', x, y:154})
    await delay(265)
  }
  assert.equal(await count(), 7, 'Crossing the gap slowly should keep the buttons visible')
  page.sendInputEvent({type:'mouseMove', x:39, y:132})
  await delay(75)
  assert.equal(await count(), 7)
  await run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
  await until(async () => !await count(), 'Escape should dismiss the shortcuts')

  for (const key of ['chat','book','album']) {
    const invoke = await choose(key)
    if (key === 'chat') {
      await invoke("document.querySelector('[name=model]').value='unsent-setting'")
      await run("window.deskBandit.openChat('book')")
      await until(() => invoke("!!document.querySelector('.notebook')"), 'Switch to notebook')
      await run("window.deskBandit.openChat('chat')")
      await until(() => invoke("!document.querySelector('.notebook')"), 'Return to setup')
      assert.equal(await invoke("document.querySelector('[name=model]').value"), 'unsent-setting')
    }
    if (key === 'book') {
      const notebook = await invoke("document.querySelector('.notebook').innerText")
      assert.match(notebook, /内置记忆/)
      assert.match(notebook, /小迪/)
      assert.match(notebook, /活泼/)
      assert.match(notebook, /干脆面/)
      await capture(opened(), 'book')
    }
    opened().close()
    await closed()
  }
  for (const key of ['feed','dance','sleep','wake']) {
    if (key === 'wake') {
      clickTray('展开快捷按钮')
      await until(async () => await count() === 7, 'Tray should also open shortcuts')
      await run("document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))")
      await delay(900)
      assert.equal(await count(), 7, 'Allow time to travel here from the tray')
      await capture(win, 'asleep')
    }
    const invoke = await choose(key)
    assert.equal(await invoke("document.querySelectorAll('audio').length"), 0)
    if (key !== 'wake') {
      await invoke("document.querySelectorAll('.sheet-options button')[1].click()")
      await until(() => invoke("document.querySelectorAll('.sheet-options button')[1].getAttribute('aria-pressed') === 'true'"), 'Selection did not change')
    }
    await clickButton(opened().webContents, '.commit')
    await closed()
    await motion(win, {feed:'snack', dance:'dance', sleep:'sleep', wake:'greet'}[key])
    await sound(win, {feed:'snack', dance:'dance', sleep:'sleep', wake:'wake'}[key], key === 'feed' || key === 'dance')
  }
  const controls = await choose('settings')
  await controls("document.querySelector('.software-link').click()")
  await until(() => controls("!!document.querySelector('.software')"), 'Expected software update page')
  assert.equal(await controls("window.banditSheet.update('status').then(s => s.phase)"), 'disabled')
  assert(await controls("document.querySelector('.sheet').scrollHeight <= document.querySelector('.sheet').clientHeight + 1"))
  await controls("document.querySelector('.software .sheet-options button').click()")
  await until(() => controls("!!document.querySelector('.tool-grid')"), 'Return from software update page')
  const wander = "document.querySelector('input[aria-label=闲逛]')"
  assert.equal(await controls(wander + '.checked'), true)
  await controls(wander + '.click()')
  await until(() => run("localStorage.getItem('deskbandit.wander') === 'false'"), 'Wandering was not disabled')
  const volume = level => until(() => run(`document.querySelector('audio').volume === ${level}`), 'Expected volume ' + level)
  await volume(0.6)
  await controls(`{
    const slider = document.querySelector('#action-volume')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '35')
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  await volume(0.35)
  await controls("document.querySelector('[aria-label=静音]').click()")
  await volume(0)
  await controls("document.querySelector('.tool-grid button:last-child').click()")
  await until(() => controls("!!document.querySelector('.exit-check')"), 'Exit should require confirmation')
  await controls("document.querySelector('.exit-check button').click()")
  await until(() => controls("!!document.querySelector('.tool-grid')"), 'Return to settings')
  assert.equal(await controls("document.querySelector('#action-volume').value"), '0')
  await controls("document.querySelector('[aria-label=静音]').click()")
  await volume(0.35)
  await clickButton(opened().webContents, '.tool-grid button')
  await closed()
  await until(() => !win.isVisible(), 'Settings should hide the pet')
  clickTray('设置')
  await until(opened, 'Expected settings from the tray')
  const settings = opened().webContents
  await until(() => settings.executeJavaScript("!!document.querySelector('.sheet-settings #action-volume')"), 'Missing desktop settings')
  assert.ok(!win.isVisible(), 'Opening settings should leave the pet hidden')
  assert.equal(await settings.executeJavaScript(wander + '.checked'), false, 'Wandering preference should survive reopening')
  await settings.executeJavaScript(wander + '.click()')
  await until(() => run("localStorage.getItem('deskbandit.wander') === 'true'"), 'Wandering was not restored')
  assert.equal(await settings.executeJavaScript("document.querySelector('.tool-grid button').innerText"), '显示小迪')
  await clickButton(settings, '.tool-grid button')
  await closed()
  await until(() => win.isVisible(), 'Settings should show the pet again')
  clickTray('隐藏小迪')
  let quitting = false
  app.once('before-quit', event => {
    event.preventDefault()
    quitting = true
  })
  for (const confirm of [false, true]) {
    clickTray('退出程序')
    await until(opened, 'Expected exit confirmation from the tray')
    const dialog = opened().webContents
    await until(() => dialog.executeJavaScript("!!document.querySelector('.exit-check')"), 'Missing exit confirmation')
    assert.ok(!win.isVisible() && !quitting)
    const button = confirm ? '.commit' : 'button:first-child'
    await clickButton(dialog, '.exit-check ' + button)
    await closed()
    if (confirm) await until(() => quitting, 'Confirmation should quit the app')
    else assert.ok(!quitting && !win.isVisible(), 'Cancel should leave the pet hidden')
  }
  clickTray('显示小迪')
  assert.deepEqual(win.getBounds(), original)
  console.log('All seven shortcuts, wake state, popup controls and tray menu passed')
}
