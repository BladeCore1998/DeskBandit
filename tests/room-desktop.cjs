// Three real desktop profiles and seven WebSocket peers fill a ten-person room.
const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const code = 'test-only-room-12345'
const defaultRoomAddress = '62.234.119.245:8036'
const shared = process.env.DESKBANDIT_TEST_SHARED === '1'

async function runRoom() {
  const { spawn } = require('node:child_process')
  const requests = []
  const serverModel = require('node:http').createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ body, path: req.url, key: req.headers.authorization })
    const content = JSON.stringify({ text: '栗子来了！', action: 'greet' })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  }).listen(0, '127.0.0.1')
  await once(serverModel, 'listening')
  const python = join('server', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  // Exercise an address outside the old localhost whitelist without exposing a test server.
  const relay = spawn(python, ['-m', 'uvicorn', 'main:app', '--app-dir', 'server', '--host', '127.0.0.2', '--port', '0', '--ws-max-size', '8192'], {
    env: {
      ...process.env, DESKBANDIT_ROOM_CODES: code, DESKBANDIT_MAX_USERS: '10',
      DESKBANDIT_MAX_ROOMS: '100', DESKBANDIT_DYNAMIC_LLM: '0',
      DESKBANDIT_LLM_MODEL: shared ? 'room-test' : '',
      DESKBANDIT_LLM_BASE_URL: shared ? 'http://127.0.0.1:' + serverModel.address().port + '/v1' : '',
      DESKBANDIT_LLM_API_KEY: shared ? 'server-test-only' : ''
    }, windowsHide: true
  })
  const children = [relay]
  const peers = []
  const broadcasts = []
  try {
    const url = await new Promise((resolve, reject) => {
      relay.on('error', reject)
      relay.once('exit', () => reject(new Error('Relay exited')))
      relay.stderr.on('data', data => {
        const endpoint = /http:\/\/127\.0\.0\.2:\d+/.exec(data.toString())
        if (endpoint) resolve(endpoint[0])
        process.stderr.write(data)
      })
      setTimeout(() => reject(new Error('Relay startup timed out')), 15000).unref()
    })
    for (const [index, name] of ['阿星', '小鱼', '小雨', '小云', '小熊', '小鹿', '小月'].entries()) {
      const peer = new WebSocket(url.replace('http:', 'ws:') + '/ws')
      peers.push(peer)
      const events = []
      broadcasts.push(events)
      await once(peer, 'open')
      peer.send(JSON.stringify({ type: 'join', code, name, pet: '班迪' + (index + 1), ai: false }))
      const [hello] = await once(peer, 'message')
      assert.equal(JSON.parse(hello.data).capacity, 10)
      peer.onmessage = event => {
        const entry = JSON.parse(event.data)
        if (entry.id) events.push(entry)
        if (entry.text === '动作收到') peer.close()
      }
    }
    await Promise.all(['A', 'B', 'C'].map(async side => {
      const args = [__filename]
      if (side === 'B') args.push('--', 'deskbandit://join?link=' + encodeURIComponent(url + '/invite#' + code))
      const child = spawn(require('electron'), args, {
        stdio: 'inherit', env: { ...process.env, ROOM_TEST_URL: url, ROOM_SIDE: side }
      })
      children.push(child)
      const [status] = await once(child, 'exit')
      assert.equal(status, 0, 'Desktop ' + side + ' failed')
    }))
    for (const events of broadcasts) {
      assert.deepEqual(events, broadcasts[0])
      assert.equal(events.filter(e => e.type === 'ai').length, 4)
      assert.ok(events.some(e => e.type === 'sticker' && e.sticker === 12))
      assert.doesNotMatch(JSON.stringify(events), /这里是我的私聊|test-only-room|server-test-only/)
    }
    assert.equal(requests.length, shared ? 1 : 0)
    if (shared) {
      assert.equal(requests[0].key, 'Bearer server-test-only')
      assert.equal(requests[0].path, '/v1/chat/completions')
      assert.equal(JSON.parse(requests[0].body).model, 'room-test')
      assert.match(requests[0].body, /你叫栗子/)
      assert.doesNotMatch(requests[0].body, /这里是我的私聊|test-only-room/)
    }
    console.log('Ten users passed room checks. Shared model:', shared)
  } finally {
    serverModel.close()
    for (const peer of peers) peer.close()
    for (const child of children) if (child.exitCode === null) child.kill()
  }
}

async function desktop() {
  const { app, BrowserWindow, clipboard, Tray } = require('electron')
  // Watch the real tray and drive its registered handler without moving the pointer.
  let tray, tooltip
  const setToolTip = Tray.prototype.setToolTip
  Tray.prototype.setToolTip = function (text) {
    tray = this
    tooltip = text
    return setToolTip.call(this, text)
  }
  let copied
  clipboard.writeText = async text => { copied = text }
  const link = process.env.ROOM_TEST_URL + '/invite#' + code
  const receive = url => app.emit('second-instance', {}, ['DeskBandit.exe', '--', 'deskbandit://join?link=' + encodeURIComponent(url)])
  const { createServer } = require('node:http')
  const first = process.env.ROOM_SIDE === 'A'
  const second = process.env.ROOM_SIDE === 'B'
  const name = first ? '小林' : second ? '小夏' : '小秋'
  const pet = first ? '栗子' : second ? '团子' : '桃子'
  const profile = join(__dirname, '../out/test-profile')
  mkdirSync(profile, { recursive: true })
  const root = mkdtempSync(join(profile, 'room-'))
  process.env.DESKBANDIT_TEST_ROOT = root
  app.setPath('appData', root)
  const requests = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    const content = JSON.stringify({ text: pet + '来了！', action: 'greet' })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  }).listen(0, '127.0.0.1')
  await once(model, 'listening')
  const created = once(app, 'browser-window-created')
  require('../out/main/index.js')
  const [, win] = await created
  win.webContents.setAudioMuted(true)
  await once(win, 'show')
  if (first) tray.emit('double-click')
  else if (!second) await win.webContents.executeJavaScript('window.deskBandit.openChat()')
  while (BrowserWindow.getAllWindows().length < 2) await delay(20)
  const panel = BrowserWindow.getAllWindows().find(w => w !== win)
  if (!panel.isVisible()) await once(panel, 'show')
  const run = source => panel.webContents.executeJavaScript(source)
  const roomAddress = () => run("document.querySelector('[name=roomAddress]').value")
  const petRun = source => win.webContents.executeJavaScript(source)
  const wait = async (condition, check = run) => {
    for (let i = 0; i < 300; i++) {
      if (await check(condition)) return
      await delay(40)
    }
    assert.fail(condition + '\n' + await run('document.body.innerText'))
  }
  const fill = (field, value) => run('(() => { const el = document.querySelector("[name=' + field + ']");' +
    'Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' + JSON.stringify(value) + ');' +
    'el.dispatchEvent(new Event("input", {bubbles:true})) })()')
  const click = selector => run('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const paste = (name, text) => run(`(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', ${JSON.stringify(text)})
    document.querySelector('[name=${name}]').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })()`)
  const capture = async filename => {
    if (first && process.env.DESKBANDIT_PREVIEW) {
      panel.moveTop()
      panel.focus()
      await delay(550)
      writeFileSync(join(profile, filename + '.png'), (await panel.capturePage()).toPNG())
    }
  }
  await wait("!!document.querySelector('.open-room')")
  if (second) {
    await wait("document.body.innerText.includes('朋友邀请你加入群聊')")
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), code)
    assert.equal(await roomAddress(), process.env.ROOM_TEST_URL)
  } else {
    if (!first) {
      // A profile from an earlier version may have names but no usable address.
      await run("localStorage.setItem('deskbandit.room', JSON.stringify({name:'小秋', pet:'桃子', address:'  '}))")
      await click('.open-room')
    }
    await wait("!!document.querySelector('[name=roomAddress]')")
    assert.equal(await roomAddress(), defaultRoomAddress)
    if (!first) assert.equal(await run("document.querySelector('[name=roomPet]').value"), pet)
    await click('[name=createTab]')
    assert.equal(await roomAddress(), defaultRoomAddress)
  }
  await wait("document.querySelector('[name=roomAI]')?.disabled")
  await click('.room-shell [aria-label=返回对话]')
  await fill('baseURL', 'http://127.0.0.1:' + model.address().port + '/v1')
  await fill('model', 'local-test')
  await click('.setup .primary')
  await wait("!!document.querySelector('[name=question]')")
  await run("window.banditChat.send('这里是我的私聊')")
  await wait("!!document.querySelector('.answer') && !!document.querySelector('.open-room:enabled')")
  const checkHeader = async () => {
    const dimensions = await run(`(() => {
      const header = document.querySelector('main.chat-shell:not([hidden]) header')
      return [header, ...header.children].map(el => [el.className, el.clientWidth, el.scrollWidth, el.clientHeight])
    })()`)
    assert.ok(dimensions[0][3] <= 66 && dimensions.every(([, width, scroll]) => scroll <= width + 1),
      'Title bar must fit on one row: ' + JSON.stringify(dimensions))
  }
  await checkHeader()
  if (first) {
    await click('[aria-label=最小化]')
    await wait('minimize private chat', () => panel.isMinimized())
    await petRun('window.deskBandit.openChat()')
    await wait('restore private chat', () => panel.isVisible() && !panel.isMinimized())
  }
  assert.equal(await petRun("!!document.querySelector('.speech-sender')"), false)
  await capture('room-entry')
  if (first) await click('.open-room')
  else {
    receive(link)
    await wait("document.body.innerText.includes('朋友邀请你加入群聊')")
  }
  await wait("!!document.querySelector('[name=roomPet]')")
  await fill('roomPet', pet)
  await fill('roomName', name)
  if (first) {
    await paste('roomAddress', link)
  }
  await wait("document.querySelector('[name=roomCode]').value.length > 0")
  assert.equal(await roomAddress(), process.env.ROOM_TEST_URL)
  assert.equal(await run("document.querySelector('[name=roomCode]').value"), code)
  if (!first && !second) {
    await fill('roomAddress', new URL(process.env.ROOM_TEST_URL).host)
    await click('[name=switchCode]')
    await paste('roomCode', code)
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), code)
  }
  assert.ok(await run("document.querySelector('.room-privacy').textContent.includes('HTTP 明文')"))
  assert.equal(await run("document.querySelector('[name=roomAI]').ariaPressed"), 'true')
  assert.equal(await run("!!document.querySelector('[name=serverAI]')"), false)
  await click('[name=checkRoom]')
  await wait("document.body.innerText.includes('最多 10 人')")
  assert.equal(await run("!!document.querySelector('[name=serverAI]')"), shared)
  if (first && shared) await click('[name=serverAI]')
  assert.ok(await run("document.querySelector('.room-setup').scrollHeight <= document.querySelector('.room-setup').clientHeight + 1"))
  await capture('room-setup')
  await click('.room-setup .primary')
  await wait("document.body.innerText.includes('10 / 10 在线')")
  if (first) {
    await click('.room-roster')
    await wait("document.querySelectorAll('.room-member').length === 10")
    await capture('room-members')
    await click('.room-roster')
  }
  await fill('roomMessage', name + '报到')
  await click('[aria-label=发送到房间]')
  await wait("document.querySelectorAll('.room-entry').length >= 3")
  if (first) {
    await click('.room-tools button:nth-child(3)')
    await capture('room-invite')
    await click('[name=inviteAll]')
    await fill('roomMessage', '班迪们，打声招呼吧')
    await click('[aria-label=发送到房间]')
  }
  await wait("document.querySelectorAll('.room-entry.ai').length === 3")
  await wait("document.querySelector('.speech-sender')?.textContent === '回应 小林'", petRun)
  assert.equal(requests.length, first && shared ? 1 : 2)
  if (!first || !shared) {
    assert.match(requests[1].messages[0].content, new RegExp('你叫' + pet))
    assert.doesNotMatch(JSON.stringify(requests[1]), /这里是我的私聊|test-only-room/)
  }
  assert.match(await run('document.body.innerText'), /栗子来了！/)
  assert.match(await run('document.body.innerText'), /团子来了！/)
  assert.match(await run('document.body.innerText'), /桃子来了！/)
  assert.equal(await run('window.banditChat.read().then(v => v.turns.length)'), 1)
  await capture('room-replies')
  if (first) {
    await click('.room-tools button:first-child')
    await capture('room-stickers')
    await click('.room-stickers [aria-label=抱一下]')
  }
  await wait("!!document.querySelector('.room-entry img,.room-entry .room-fallback')")
  await wait("document.querySelector('.pet canvas').dataset.motion === 'hug'", petRun)
  assert.equal(await petRun("document.querySelector('.speech-sender')?.textContent"), first ? '小林（我）' : '来自 小林')
  await capture('room-chat')
  if (!first) {
    if (second) {
      await click('.room-tools button:nth-child(2)')
      await click('.room-actions button:nth-child(3)')
    }
    await wait("document.body.innerText.includes('动作收到')")
    panel.close()
    await wait('native close hides an active room', () => !panel.isVisible())
  } else {
    await wait("document.querySelector('.room-entry:last-child canvas')?.dataset.motion === 'dance'")
    await wait("document.querySelector('.pet canvas').dataset.motion === 'dance'", petRun)
    assert.equal(await petRun("document.querySelector('.speech-sender')?.textContent"), '来自 小夏')
    if (process.env.DESKBANDIT_PREVIEW) {
      win.moveTop()
      await delay(750)
      writeFileSync(join(profile, 'room-sender.png'), (await win.capturePage()).toPNG())
    }
    await click('.room-tools button:nth-child(3)')
    await run("Array.from(document.querySelectorAll('.room-invite button')).find(b => b.textContent.includes('@团子')).click()")
    await fill('roomMessage', '单独请团子回答')
    await click('[aria-label=发送到房间]')
    await wait("document.querySelectorAll('.room-entry.ai').length === 4")
    assert.match(await run("document.querySelector('.room-entry:last-child').textContent"), /团子来了！/)
    await fill('roomMessage', '动作收到')
    await click('[aria-label=发送到房间]')
    await wait("document.body.innerText.includes('等待朋友加入')")
    await wait("!document.querySelector('.speech-sender')", petRun)
    assert.equal(await run("document.querySelectorAll('.room-entry.ai').length"), 4)
    await click('.room-share')
    await wait("document.body.innerText.includes('已复制邀请链接')")
    assert.equal(copied, link)
    assert.ok(!(await run('localStorage.getItem("deskbandit.room")')).includes(code))
    await capture('room-share')
    // Render the relay's actual page without handing off to the OS protocol handler.
    const page = new BrowserWindow({ show: false, width: 520, height: 600, webPreferences: { sandbox: true } })
    page.webContents.on('will-navigate', event => event.preventDefault())
    const expected = 'deskbandit://join?link=' + encodeURIComponent(link)
    try { await page.loadURL(copied) }
    catch (error) {
      // Electron can report the intercepted automatic handoff as an aborted load.
      if (error.code !== 'ERR_ABORTED' || error.url !== expected) throw error
    }
    const deep = await page.webContents.executeJavaScript("document.querySelector('#launch:not([hidden])')?.href")
    assert.equal(deep, expected)
    assert.match(await page.webContents.executeJavaScript("document.querySelector('#hint').textContent"), /HTTP.*明文传输/)
    if (process.env.DESKBANDIT_PREVIEW) {
      await delay(220)
      writeFileSync(join(profile, 'room-landing.png'), (await page.capturePage()).toPNG())
    }
    assert.equal(await page.webContents.executeJavaScript(`(async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      await document.querySelector('#copy').onclick()
      const field = document.querySelector('#link')
      return !field.hidden && field.value.slice(field.selectionStart, field.selectionEnd)
    })()`), copied)
    for (const code of ['MANGO', 'MANG0', 'MANGOX']) {
      const url = process.env.ROOM_TEST_URL + '/invite#' + code + '.abcdefgh12345678'
      const target = 'deskbandit://join?link=' + encodeURIComponent(url)
      await page.loadURL('about:blank')
      try { await page.loadURL(url) }
      catch (error) {
        if (error.code !== 'ERR_ABORTED' || error.url !== target) throw error
      }
      const handoff = await page.webContents.executeJavaScript("document.querySelector('#launch:not([hidden])')?.href")
      assert.equal(handoff, code === 'MANGO' ? target : undefined)
    }
    page.destroy()
    receive(link + '2')
    await wait("!!document.querySelector('.room-switch')")
    await click('.room-switch button')
    assert.ok(await run("!!document.querySelector('.room-exit')"))
    await click('.room-exit')
    await click('.open-room')
    assert.equal(await run("document.querySelector('[name=roomPet]').value"), pet)
    assert.equal(await roomAddress(), process.env.ROOM_TEST_URL)
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), '')
    await click('[name=historyTab]')
    await wait("document.querySelectorAll('.archive-item').length === 1")
    await capture('room-history-list')
    await click('.archive-item')
    await wait("document.querySelectorAll('.room-entry.ai').length === 4")
    assert.match(await run("document.querySelector('.room-shell .chat-log').textContent"), /动作收到/)
    assert.doesNotMatch(await run("document.querySelector('.room-shell').textContent"), /这里是我的私聊|test-only-room/)
    await capture('room-history')
    {
      const child = require('node:child_process').spawn(process.execPath, [__filename, '--', deep], {
        env: { ...process.env, ROOM_LINK_LAUNCH: '1' }, windowsHide: true
      })
      assert.equal((await once(child, 'exit'))[0], 0)
      await wait("document.body.innerText.includes('等待朋友加入')")
      await wait("document.querySelectorAll('.room-entry.ai time').length === 4")
      assert.equal(await run("document.querySelectorAll('.room-history-end').length"), 1)
      assert.equal(await run("!!document.querySelector('.archive-bar')"), false)
      assert.equal(await run("document.querySelector('.room-member small').textContent.includes('房间模型')"), shared)
      receive(link + '2')
      await wait("!!document.querySelector('.room-switch')")
      await click('.room-switch button:last-child')
      await wait("document.querySelector('[name=roomCode]')?.value.endsWith('2')")
      assert.ok(await run("!document.querySelector('.room-exit')"))
      await capture('room-linked')
      if (!shared) {
        // Simulate the administrator disabling a previously selected shared model.
        await run(`(() => {
          const saved = JSON.parse(localStorage.getItem('deskbandit.room'))
          localStorage.setItem('deskbandit.room', JSON.stringify({ ...saved, mode: 'server' }))
        })()`)
        receive(copied)
        await wait("document.body.innerText.includes('房间模型暂不可用')")
        assert.equal(await run("document.querySelector('[name=roomAI]').ariaPressed"), 'false')
        assert.ok(await run("!document.querySelector('.room-exit')"))
      }
    }
    await click('[name=createTab]')
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), '')
    await click('[name=checkRoom]')
    await wait("document.body.innerText.includes('仅转发消息')")
    await capture('room-create')
    await paste('roomCode', 'TOOLONG')
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), '')
    await fill('roomCode', 'abcd')
    await click('.room-setup .primary')
    await wait("document.body.innerText.includes('5 位大写英文字母')")
    await fill('roomCode', '')
    await click('.room-setup .primary')
    const current = "document.querySelector('.ticket-code')?.textContent"
    await wait(current)
    await capture('room-manage')
    const initial = await run(current)
    assert.equal(await run("document.querySelectorAll('.room-entry').length"), 0)
    assert.match(initial, /^[A-Z]{5}$/)
    assert.equal(await run("document.querySelectorAll('.ticket-code strong').length"), 5)
    const bounds = panel.getBounds()
    panel.setBounds({ ...bounds, width: 340, height: 420 })
    await wait("innerWidth <= 342 && innerHeight <= 422")
    await checkHeader()
    await capture('room-small')
    const cardFits = "((view) => view.scrollWidth <= view.clientWidth && view.scrollHeight <= view.clientHeight + 1)(document.querySelector('.access-view'))"
    assert.ok(await run(cardFits))
    await click('[name=changeCode]')
    await capture('room-small-rotate')
    assert.ok(await run(cardFits))
    await click('.change-form [type=button]')
    panel.setBounds(bounds)
    await wait("innerHeight >= " + (bounds.height - 2))
    await click('[name=copyCode]')
    await wait("document.body.innerText.includes('已复制邀请码')")
    assert.equal(copied, initial)
    await click('[name=copyLink]')
    await wait("document.body.innerText.includes('已复制邀请链接')")
    const prefix = process.env.ROOM_TEST_URL + '/invite#'
    assert.ok(copied.startsWith(prefix + initial + '.'))
    assert.equal(copied.split('.').at(-1).length, 16)
    await click('[name=changeCode]')
    await click('[name=rotateCode]')
    await wait(current + ' !== ' + JSON.stringify(initial))
    const generated = await run(current)
    assert.match(generated, /^[A-Z]{5}$/)
    const friend = new WebSocket(process.env.ROOM_TEST_URL.replace('http:', 'ws:') + '/ws')
    await once(friend, 'open')
    friend.send(JSON.stringify({ type: 'join', name: '小白', pet: '云朵', ai: false, code: generated }))
    const roster = JSON.parse((await once(friend, 'message'))[0].data)
    assert.equal(roster.access.code, generated)
    await wait("document.body.innerText.includes('2 / 10 在线')")
    await click('.access-toggle')
    await click('[name=changeCode]')
    await fill('replacement', generated.toLowerCase())
    await click('[name=rotateCode]')
    await wait("document.body.innerText.includes('邀请码已占用')")
    assert.equal(await run(current), generated)
    const custom = generated === 'PARTY' ? 'BERRY' : 'PARTY'
    await paste('replacement', ' ' + custom.toLowerCase() + ' ')
    assert.equal(await run("document.querySelector('[name=replacement]').value"), custom)
    await capture('room-rotate')
    assert.ok(await run("document.querySelector('[name=rotateCode]').getBoundingClientRect().bottom <= document.querySelector('.access-view').getBoundingClientRect().bottom"))
    const next = once(friend, 'message')
    await click('[name=rotateCode]')
    const update = JSON.parse((await next)[0].data)
    assert.equal(update.access.code, custom)
    assert.equal(update.pair, roster.pair)
    await wait(current + ' === ' + JSON.stringify(custom))
    await click('.room-share')
    await wait("document.body.innerText.includes('已复制邀请链接')")
    assert.equal(copied, prefix + custom + '.' + update.access.inviteId)
    assert.ok(!(await run('localStorage.getItem("deskbandit.room")')).includes(custom))
    await click('.access-toggle')
    friend.send(JSON.stringify({ type: 'chat', pair: roster.pair, text: '换码成功', ask: false }))
    await wait("document.body.innerText.includes('换码成功')")
    friend.close()
    await wait("document.body.innerText.includes('等待朋友加入')")
    await click('.room-exit')
    await click('.open-room')
    await click('[name=historyTab]')
    await wait("document.querySelectorAll('.archive-item').length === 2")
    await click('.archive-item')
    await wait("document.querySelector('.room-entry')?.textContent.includes('换码成功')")
    assert.equal(await run("document.querySelectorAll('.room-entry').length"), 1)
    await click('[aria-label=清空此房间记录]')
    await click('.room-shell .clear-prompt button:last-child')
    await wait("document.querySelectorAll('.archive-item').length === 1")
    assert.equal(await run("window.banditChat.roomList().then(list => list.length)"), 1)
    assert.equal(await run("window.banditChat.read().then(v => v.turns.length)"), 1)
    await click('[name=createTab]')
    await run("document.querySelector('[name=roomCode]').focus()")
    for (const keyCode of custom.toLowerCase()) panel.webContents.sendInputEvent({ type: 'char', keyCode })
    await wait("document.querySelector('[name=roomCode]').value.length === 5")
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), custom)
    await capture('room-filled')
    assert.ok(await run("document.querySelector('[name=roomCode]').scrollLeft === 0 && document.querySelector('.code-input').scrollLeft === 0"))
    await click('.room-setup .primary')
    await wait(current + ' === ' + JSON.stringify(custom))
    receive(copied)
    await wait("!!document.querySelector('.room-switch')")
    await click('.room-switch button:last-child')
    await wait("document.querySelector('[name=roomCode]')?.value === " + JSON.stringify(custom))
    await click('.room-setup .primary')
    await wait("document.body.innerText.includes('邀请码已失效')")

    // A separate creator invites the desktop, then transfers ownership by leaving.
    const creator = new WebSocket(process.env.ROOM_TEST_URL.replace('http:', 'ws:') + '/ws')
    await once(creator, 'open')
    creator.send(JSON.stringify({ type: 'create', name: '小白', pet: '云朵', ai: false }))
    const { access } = JSON.parse((await once(creator, 'message'))[0].data)
    const invitation = prefix + access.code + '.' + access.inviteId
    receive(invitation)
    await wait("document.querySelector('[name=roomCode]')?.value === " + JSON.stringify(access.code))
    await capture('room-join')
    await wait("!document.querySelector('.room-setup .primary').disabled")
    const joined = once(creator, 'message')
    await click('.room-setup .primary')
    const group = JSON.parse((await joined)[0].data)
    await wait("document.body.innerText.includes('查看邀请码')")
    creator.send(JSON.stringify({ type: 'chat', pair: group.pair, text: '原房间的记录', ask: false }))
    await once(creator, 'message')
    await wait("document.querySelector('.room-entry')?.textContent.includes('原房间的记录')")
    assert.equal(await run("!!document.querySelector('.room-history-end')"), false)
    await click('.access-toggle')
    assert.equal(await run(current), access.code)
    assert.equal(await run("!!document.querySelector('[name=changeCode]')"), false)
    const changed = access.code === 'CLOUD' ? 'STARS' : 'CLOUD'
    creator.send(JSON.stringify({ type: 'rotate', pair: group.pair, code: changed }))
    const renewal = JSON.parse((await once(creator, 'message'))[0].data)
    await wait(current + ' === ' + JSON.stringify(changed))
    await click('.room-share')
    await wait("document.body.innerText.includes('已复制邀请链接')")
    assert.equal(copied, prefix + changed + '.' + renewal.access.inviteId)
    // A plain short code works without the link, even when entered before the address.
    const left = once(creator, 'message')
    await click('.room-exit')
    await left
    await click('.open-room')
    await paste('roomCode', changed.toLowerCase())
    await fill('roomAddress', new URL(process.env.ROOM_TEST_URL).host)
    assert.equal(await run("document.querySelector('[name=roomCode]').value"), changed)
    await click('[name=checkRoom]')
    await wait("document.body.innerText.includes('仅转发消息')")
    assert.equal(await run("!!document.querySelector('[name=serverAI]')"), false)
    const rejoined = once(creator, 'message')
    await click('.room-setup .primary')
    const { pair } = JSON.parse((await rejoined)[0].data)
    await wait("document.body.innerText.includes('查看邀请码')")
    await wait("document.querySelector('.room-entry')?.textContent.includes('原房间的记录')")
    assert.equal(await run("document.querySelectorAll('.room-history-end').length"), 1)
    const normal = tooltip
    const frames = []
    const images = []
    const flash = panel.flashFrame.bind(panel)
    panel.flashFrame = flag => { frames.push(flag); flash(flag) }
    const showIcon = tray.setImage.bind(tray)
    tray.setImage = icon => { images.push(icon.toPNG()); showIcon(icon) }
    const remote = text => creator.send(JSON.stringify({ type: 'chat', pair, text, ask: false }))
    const restore = async () => {
      tray.emit('double-click')
      await wait('restore and acknowledge room', () =>
        panel.isVisible() && !panel.isMinimized() && panel.isFocused() && tooltip === normal)
      await wait("!!document.querySelector('.room-shell:not([hidden]) [name=roomMessage]')")
      assert.equal(await run("document.querySelector('[name=roomMessage]').value"), '还没发出去')
      assert.equal(frames.at(-1), false)
    }
    await fill('roomMessage', '还没发出去')
    await click('.room-shell [aria-label=最小化]')
    await wait('minimize to taskbar', () => panel.isMinimized())
    await run(`window.banditChat.postRoom(${pair}, {type:'chat', text:'自己的消息', ask:false})`)
    await wait("document.body.innerText.includes('自己的消息')")
    assert.equal(tooltip, normal)
    assert.deepEqual(frames, [])
    remote('最小化时收到')
    await wait('flash minimized taskbar button', () => frames.at(-1) === true)
    assert.ok(panel.isMinimized())
    await restore()
    assert.ok(await run("document.body.innerText.includes('最小化时收到')"))
    remote('正在看群聊')
    await wait("document.body.innerText.includes('正在看群聊')")
    assert.deepEqual(frames, [true, false])

    await click('.room-shell [aria-label=关闭]')
    await wait('hide the connected panel', () => !panel.isVisible())
    images.length = 0
    remote('关窗后收到')
    await wait('blink the tray icon', () => images.length >= 2)
    assert.notDeepEqual(images[0], images[1])
    assert.match(tooltip, /新消息/)
    assert.ok(!panel.isVisible())
    await petRun("window.deskBandit.openChat('album')")
    await wait("!!document.querySelector('.album') && !!document.querySelector('.room-shell[hidden]')")
    assert.match(tooltip, /新消息/, 'Opening the album must not mark a hidden room as read')
    await restore()
    assert.deepEqual(images.at(-1), images[1])
    assert.ok(await run("document.body.innerText.includes('关窗后收到')"))

    await petRun("window.deskBandit.openChat('book')")
    await wait("!!document.querySelector('.room-shell[hidden]') && !!document.querySelector('.notebook')")
    remote('看小本子时收到')
    await wait('alert while the room is behind the notebook', () => tooltip !== normal)
    await restore()
    assert.ok(await run("document.body.innerText.includes('看小本子时收到')"))
    creator.close()
    await wait("document.body.innerText.includes('管理邀请码')")
    await click('.access-toggle')
    await click('[name=changeCode]')
    await click('[name=rotateCode]')
    await wait(current + ' && ' + current + ' !== ' + JSON.stringify(changed))
  }
  assert.equal(requests.length, first && shared ? 1 : second ? 3 : 2)
  model.close()
  win.close()
}

if (process.versions.electron && process.env.ROOM_LINK_LAUNCH) {
  setTimeout(() => require('electron').app.exit(1), 10000).unref()
  require('../out/main/index.js')
} else if (process.versions.electron) {
  const fail = err => { console.error(process.env.ROOM_SIDE, err); require('electron').app.exit(1) }
  setTimeout(() => fail('Desktop timed out'), 50000).unref()
  desktop().catch(fail)
} else {
  runRoom().catch(error => { console.error(error); process.exitCode = 1 })
}
