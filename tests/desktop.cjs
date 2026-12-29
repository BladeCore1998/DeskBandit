const { app, ipcMain, BrowserWindow, screen, Tray } = require('electron')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { join, dirname } = require('node:path')
const { mkdirSync, mkdtempSync, writeFileSync, readFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { once } = require('node:events')

// Exercise the menu registered with Electron without moving the user's pointer.
let tray, trayMenu
const setContextMenu = Tray.prototype.setContextMenu
Tray.prototype.setContextMenu = function (menu) {
  tray = this
  trayMenu = menu
  return setContextMenu.call(this, menu)
}
function clickTray(label) {
  const item = trayMenu?.items.find(item => item.label === label && item.visible && item.enabled)
  assert.ok(item, 'Missing tray action: ' + label)
  item.click()
}

// Run the real main process with an isolated profile, even if a pet is already open.
const profile = app.isPackaged ? dirname(process.execPath) : join(__dirname, '../out/test-profile')
mkdirSync(profile, { recursive: true })
const testRoot = app.isPackaged ? profile : mkdtempSync(join(profile, 'run-'))
const appData = join(testRoot, 'Roaming')
mkdirSync(appData)
app.setPath('appData', appData)
if (!app.isPackaged) process.env.DESKBANDIT_TEST_ROOT = testRoot
const installed = app.isPackaged && process.env.TEST_MODE === 'installed'
const expected = installed ? join(appData, 'DeskBandit') : join(testRoot, 'data')
const timeout = setTimeout(() => {
  console.error('DeskBandit did not finish its desktop checks in 100s')
  app.exit(1)
}, 100000)

async function until(condition, label) {
  const deadline = Date.now() + (app.isPackaged ? 12000 : 5000)
  while (!(await condition())) {
    if (Date.now() > deadline) assert.fail(label)
    await delay(30)
  }
}

async function motion(win, name) {
  await until(() => win.webContents.executeJavaScript(
    `document.querySelector('.pet canvas')?.dataset.motion === '${name}'`
  ), 'Expected motion: ' + name)
}

async function sound(win, name, loop = false) {
  await until(() => win.webContents.executeJavaScript(`(() => {
    const player = document.querySelector('.stage audio')
    return player && player.currentSrc.endsWith('/sounds/${name}.wav') &&
      player.loop === ${loop} && player.currentTime > 0 && !player.paused
  })()`), 'Expected audio playback: ' + name)
}

async function capturePet(win, name, ms) {
  if (!process.env.DESKBANDIT_PREVIEW) return
  await delay(ms)
  writeFileSync(join(profile, 'pet-' + name + '.png'), (await win.webContents.capturePage()).toPNG())
}

async function verifyChat(pet) {
  const requests = []
  const auth = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    auth.push(req.headers.authorization)
    if (requests.length === 3) {
      res.writeHead(401)
      res.end('private error body')
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = content => res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
    if (requests.length >= 8) {
      if (requests.length === 8) send(JSON.stringify({
        action: 'happy', text: '等你弹给我听！',
        memory: { kind: 'topic', text: '我在学弹钢琴', keyword: '钢琴' }
      }))
      else send(JSON.stringify({ action: 'hug', text: '慢慢来，我陪你。' }))
      res.end('data: [DONE]\n\n')
      return
    }
    if (requests.length === 6) {
      send('{"action":"sur')
      await delay(80)
      send('prise","text":"你发现了')
      await delay(460)
      send('我的**小秘密**！"}\n{"action":"hug","text":"分你半块干脆面，再给你一个大大的拥抱！"}')
      res.end('data: [DONE]\n\n')
      return
    }
    if (requests.length === 7) {
      send('{"action":"dance","text":"一起')
      await delay(400)
      send('跳支舞吧！"}')
      res.end('data: [DONE]\n\n')
      return
    }
    if (requests.length > 3) {
      const content = requests.length === 4 ? '好呀，阿星！' : '你是小星。'
      res.end('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n')
      return
    }
    res.write('data: {"choices":[{"delta":{"content":"当然是"}}]}\n\n')
    if (requests.length === 2) return // Deliberately wait for Stop to close the stream.
    await delay(350)
    res.end('data: {"choices":[{"delta":{"content":"干脆面啦！"}}]}\n\ndata: [DONE]\n\n')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    assert.equal(await pet.webContents.executeJavaScript('typeof window.banditChat'), 'undefined')
    await pet.webContents.executeJavaScript('window.deskBandit.openChat()')
    const panel = () => BrowserWindow.getAllWindows().find(w => w !== pet && w.isVisible())
    await until(panel, 'Expected chat window')
    let page = panel().webContents
    const run = source => page.executeJavaScript(source)
    const waitFor = source => until(() => run(source), source)
    const capture = async name => {
      if (!process.env.DESKBANDIT_PREVIEW) return
      await delay(350)
      writeFileSync(join(profile, name + '.png'), (await page.capturePage()).toPNG())
    }
    const fill = (name, value) => run(`(() => {
      const field = document.querySelector('[name="${name}"]')
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)})
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    })()`)
    await waitFor("!!document.querySelector('[name=baseURL]')")
    assert.equal(await run('typeof window.deskBandit'), 'undefined')
    assert.equal(await run('typeof window.require'), 'undefined')
    await capture('settings')
    assert.equal(await run("document.querySelector('[name=reasoning]').value"), 'auto')
    assert.ok(await run("document.querySelector('[name=reasoningEffort]').disabled"))
    await fill('baseURL', 'https://opencode.ai/inference/go/openai/v1')
    await fill('model', 'opencode-go/deepseek-v4.1-flash')
    await fill('reasoning', 'on')
    assert.deepEqual(await run("Array.from(document.querySelector('[name=reasoningEffort]').options, o => o.value)"),
      ['low', 'high', 'max'])
    await fill('reasoningEffort', 'max')
    await capture('go-settings')
    await fill('key', 'test-go-key')
    await fill('baseURL', 'api.deepseek.com')
    assert.equal(await run("document.querySelector('[name=key]').value"), '')
    await fill('model', 'deepseek-v4.1-flash')
    await fill('key', 'test-deepseek-key')
    await run("document.querySelector('form').requestSubmit()")
    await waitFor("!!document.querySelector('textarea')")
    assert.equal(await run('window.banditChat.read().then(data => data.settings.model)'), 'deepseek-flash')
    assert.equal(JSON.parse(readFileSync(join(app.getPath('userData'), 'config.json'), 'utf8')).reasoningEffort, 'max')
    await run("document.querySelector('[aria-label=聊天设置]').click()")
    assert.equal(await run("document.querySelector('[name=reasoningEffort]').value"), 'max')
    await fill('baseURL', 'https://api.deepseek.com/chat/completions/')
    assert.ok(await run("document.body.innerText.includes('已保存')"))
    await capture('saved-settings')
    await fill('reasoning', 'off')
    assert.ok(await run("document.querySelector('[name=reasoningEffort]').disabled"))
    await run("document.querySelector('form').requestSubmit()")
    await waitFor("!!document.querySelector('textarea')")
    assert.ok(await run('window.banditChat.read().then(data => data.settings.hasKey)'))
    assert.equal(await run('window.banditChat.read().then(data => data.settings.reasoningEffort)'), 'none')
    await run("document.querySelector('[aria-label=聊天设置]').click()")
    await fill('baseURL', 'http://127.0.0.1:' + server.address().port + '/v1')
    assert.equal(await run("document.body.innerText.includes('已保存')"), false)
    await fill('model', 'test-chat')
    await fill('reasoning', 'on')
    await fill('reasoningEffort', 'medium')
    await fill('key', 'secret-for-desktop-test')
    await run("document.querySelector('[name=sharePet]').click()")
    await run("document.querySelector('form').requestSubmit()")
    await waitFor("!!document.querySelector('textarea')")
    const settings = await run('window.banditChat.read().then(data => data.settings)')
    assert.ok(settings.hasKey)
    assert.equal(settings.key, undefined)
    assert.doesNotMatch(readFileSync(join(app.getPath('userData'), 'config.json'), 'utf8'), /secret-for-desktop-test/)
    await capture('ready')
    pet.webContents.send('pet:action', 'feed')
    await until(() => pet.webContents.executeJavaScript("!!document.querySelector('.snack')"), 'Expected feeding')
    assert.equal(requests.length, 0)
    await fill('question', '刚才吃了什么？')
    await waitFor("document.querySelector('.welcome canvas')?.dataset.motion === 'rub'")
    await run("document.querySelector('form').requestSubmit()")
    await waitFor("document.body.innerText.includes('当然是干脆面啦！')")
    const petRun = code => pet.webContents.executeJavaScript(code)
    const bubble = value => until(() => petRun(`document.querySelector('.speech-text')?.textContent === ${JSON.stringify(value)}`), 'Missing speech: ' + value)
    await bubble('当然是干脆面啦！')
    await motion(pet, 'reply')
    assert.equal(requests.length, 1)
    assert.equal(auth[0], 'Bearer secret-for-desktop-test')
    assert.equal(requests[0].reasoning_effort, 'medium')
    assert.equal(requests[0].thinking, undefined)
    assert.match(requests[0].messages[0].content, /用户喂了你一块干脆面/)
    assert.equal(requests[0].messages.at(-1).content, '刚才吃了什么？')
    await capture('chat')
    const click = async label => {
      const selector = `[aria-label="${label}"]`
      await waitFor(`document.querySelector('${selector}')?.disabled === false`)
      await run(`document.querySelector('${selector}').click()`)
    }
    await click('关闭')
    await until(() => !panel(), 'Expected chat window to close')
    assert.ok(pet.isVisible())
    await pet.webContents.executeJavaScript('window.deskBandit.openChat()')
    await until(panel, 'Expected chat window to reopen')
    page = panel().webContents
    await waitFor("document.body.innerText.includes('当然是干脆面啦！')")
    await fill('question', '请暂停')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer')[1]?.textContent === '当然是'")
    await bubble('当然是')
    assert.equal(requests[1].messages.at(-2).content, '当然是干脆面啦！')
    pet.webContents.send('pet:action', 'sleep')
    await click('停止')
    await waitFor("document.querySelector('textarea').value === '请暂停' && !document.querySelector('[aria-label=发送]').disabled")
    assert.equal(await petRun("!!document.querySelector('.speech')"), false)
    assert.equal(await run('document.querySelectorAll(".answer").length'), 1)
    await click('发送')
    await waitFor("document.body.innerText.includes('401')")
    assert.doesNotMatch(await run('document.body.innerText'), /private error body/)
    assert.equal(requests[2].messages.length, 4)
    assert.ok(await pet.webContents.executeJavaScript("!!document.querySelector('.sleep')"))
    await click('清空对话')
    await run("document.querySelector('.clear-prompt button:last-child').click()")
    await waitFor("!!document.querySelector('.welcome')")
    assert.equal(await run('window.banditChat.read().then(data => data.turns.length)'), 0)
    await fill('question', '以后叫我阿星吧')
    await click('发送')
    await waitFor("!!document.querySelector('.suggestion')")
    await motion(pet, 'sleep')
    pet.webContents.send('pet:action', 'wake')
    await motion(pet, 'confirm')
    await capturePet(pet, 'confirm', 340)
    await capture('suggestion')
    assert.equal(requests.length, 4)
    assert.equal(await run('window.banditChat.read().then(v => v.notebook.notes.length)'), 0)
    await click('查看建议')
    await waitFor("document.querySelector('[name=noteText]')?.value === '阿星'")
    await fill('noteText', '小星')
    await capture('editor')
    await click('确认记住')
    await waitFor("!!document.querySelector('[name=question]')")
    await motion(pet, 'proud')
    await capturePet(pet, 'proud', 820)
    await click('小迪的小本子')
    await waitFor("document.body.innerText.includes('小星')")
    await capture('notebook')
    await click('性格')
    assert.equal(await run("document.querySelector('[aria-label=活泼]').getAttribute('aria-pressed')"), 'true')
    await click('温柔')
    await waitFor("document.querySelector('[aria-label=温柔]').getAttribute('aria-pressed') === 'true'")
    await capture('voice')
    pet.webContents.send('pet:action', 'feed')
    await until(() => pet.webContents.executeJavaScript("document.body.innerText.includes('给你留了半块')"), 'Expected gentle offline lines')
    await click('返回对话')
    await fill('question', '记住：我偏好短回答')
    await click('发送')
    await waitFor("!!document.querySelector('[name=noteText]')")
    await click('确认记住')
    await waitFor("!!document.querySelector('[name=question]')")
    assert.equal(requests.length, 4)
    await fill('question', '我是谁？')
    await click('发送')
    await until(() => requests.length === 5, 'Expected the next question')
    assert.match(requests[4].messages[0].content, /温柔耐心/)
    assert.match(requests[4].messages.at(-1).content, /小星/)
    assert.match(requests[4].messages.at(-1).content, /短回答/)
    assert.doesNotMatch(JSON.stringify(requests[4].messages), /阿星/)
    await waitFor("document.querySelectorAll('.answer').length === 2 && !document.querySelector('[aria-label=停止]')")
    await click('小迪的小本子')
    await click('清空记忆')
    await motion(pet, 'confirm')
    await click('确认忘记')
    await waitFor("!!document.querySelector('.empty-book')")
    assert.match(await run("document.querySelector('.notebook').innerText"), /温柔耐心/)
    assert.equal(await run('window.banditChat.read().then(v => v.notebook.notes.length)'), 0)
    await click('返回对话')
    await fill('question', '你的尾巴里藏了什么？')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer')[2]?.textContent === '你发现了'")
    await motion(pet, 'surprise')
    await waitFor("document.querySelector('.answer strong')?.textContent === '小秘密'")
    await bubble('你发现了我的小秘密！')
    assert.doesNotMatch(await run('document.body.innerText'), /"action"|\*\*/)
    await capturePet(pet, 'surprise', 490)
    await capture('dialogue')
    await motion(pet, 'hug')
    await bubble('分你半块干脆面，再给你一个大大的拥抱！')
    await capturePet(pet, 'hug', 1830)
    assert.ok(await petRun(`(() => {
      const box = document.querySelector('.speech')
      const r = box.getBoundingClientRect()
      return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && box.scrollWidth <= box.clientWidth
    })()`), 'Speech must fit the transparent window')
    await petRun("document.querySelector('.speech-step').click()")
    await motion(pet, 'idle')
    await click('再演一次')
    await motion(pet, 'surprise')
    await bubble('你发现了我的小秘密！')
    await petRun("document.querySelector('[aria-label=下一句]').click()")
    await motion(pet, 'hug')
    assert.equal(requests.length, 6, 'Replay should not contact the model')
    await fill('question', '跳个舞吧！')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer')[3]?.textContent === '一起'")
    panel().close()
    await until(() => !panel(), 'Expected chat panel to close mid-reply')
    await bubble('一起跳支舞吧！')
    await motion(pet, 'dance')
    assert.equal(requests[6].messages.at(-2).content, '你发现了我的**小秘密**！\n分你半块干脆面，再给你一个大大的拥抱！')
    await petRun("document.querySelector('.speech-text').click()")
    await until(panel, 'Speech should open the full conversation')
    page = panel().webContents
    await waitFor("document.querySelectorAll('.answer')[3]?.textContent === '一起跳支舞吧！'")
    await click('清空对话')
    await run("document.querySelector('.clear-prompt button:last-child').click()")
    await motion(pet, 'idle')
    assert.equal(await petRun("!!document.querySelector('.speech')"), false)
    await fill('question', '对了，我在学弹钢琴。')
    await click('发送')
    await click('查看建议')
    await waitFor("document.querySelector('[name=keyword]')?.value === '钢琴'")
    await click('确认记住')
    await waitFor("!!document.querySelector('[name=question]')")
    assert.doesNotMatch(await run("document.querySelector('.answer').innerText"), /memory/)
    await fill('question', '明天我要参加面试')
    await click('发送')
    await click('查看建议')
    await waitFor("!!document.querySelector('[name=eventDate]')")
    assert.equal(await run("document.querySelector('[name=checkIn]').checked"), false)
    await run("document.querySelector('[name=checkIn]').click()")
    await capture('event-editor')
    await click('确认记住')
    await waitFor("!!document.querySelector('[name=question]')")
    await fill('question', '我今天很开心。')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer').length === 3 && !document.querySelector('[aria-label=停止]')")
    await fill('question', '如何学音乐')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer').length === 4 && !document.querySelector('[aria-label=停止]')")
    assert.match(requests.at(-1).messages.at(-1).content, /我在学弹钢琴/)
    assert.match(requests.at(-1).messages[0].content, /自述很开心/)
    await click('小迪的小本子')
    await click('相伴')
    await waitFor("document.querySelector('.memory-event')?.innerText.includes('面试')")
    assert.match(await run("document.querySelector('.moods').innerText"), /很开心/)
    await capture('together')
    await click('上下文')
    await waitFor("document.querySelector('.recall-item')?.innerText.includes('钢琴')")
    assert.match(await run("document.querySelector('.recall-item').innerText"), /语义/)
    assert.equal(await run('window.banditChat.read().then(data => data.notebook.report.offline)'), true)
    await capture('context')
    await run("document.querySelector('.budget button').click()")
    await waitFor("document.querySelector('.budget button').getAttribute('aria-pressed') === 'true'")
    await run("document.querySelector('.context-info .erase-notes').click()")
    await click('确认重置')
    await waitFor("!document.querySelector('.clear-prompt')")
    await click('返回对话')
    assert.equal(await run("document.querySelectorAll('.answer').length"), 4)
    await fill('question', '换个话题')
    await click('发送')
    await waitFor("document.querySelectorAll('.answer').length === 5 && !document.querySelector('[aria-label=停止]')")
    assert.equal(requests.at(-1).messages.length, 2)
    assert.doesNotMatch(requests.at(-1).messages[0].content, /自述很开心/)
    assert.equal(requests.length, 12)
    panel().close()
  } finally {
    server.close()
  }
}

// Drive the real window with a repeatable diagonal drag, without moving the user's mouse.
// Fractional Windows scaling can round each native window edge by a DIP.
async function verifyDragBounds(win) {
  const initial = win.getBounds()
  const page = win.webContents
  const original = screen.getCursorScreenPoint
  const samples = []
  let offset = 0
  let ended = false
  function record(event, phase) {
    if (event.sender !== page) return
    if (phase === 'end') ended = true
    if (phase === 'move') {
      samples.push({ offset, ...win.getBounds() })
      offset = Math.min(64, offset + 1)
    }
  }
  try {
    ipcMain.on('pet:drag', record)
    screen.getCursorScreenPoint = () => ({ x: initial.x + 148 - offset, y: initial.y + 157 - offset })
    await page.executeJavaScript(`{
      window.deskBandit.drag('start')
      for (let i = 0; i < 80; i++) window.deskBandit.drag('move')
      window.deskBandit.drag('end')
    }`)
    await until(() => ended, 'Drag did not finish')
    assert.equal(samples.length, 80)
  } finally {
    screen.getCursorScreenPoint = original
    ipcMain.off('pet:drag', record)
  }
  const first = samples[0]
  for (const sample of [...samples, { offset: 64, ...win.getBounds() }]) {
    assert(Math.abs(sample.y + sample.offset - initial.y) <= 1, 'Pet window lost the vertical grab point')
    assert(Math.abs(sample.x + sample.offset - initial.x) <= 1, 'Pet window lost the horizontal grab point')
    assert(Math.abs(sample.height - first.height) <= 1, `Pet height drifted from ${first.height} to ${sample.height}`)
    assert(Math.abs(sample.width - first.width) <= 1, `Pet width drifted from ${first.width} to ${sample.width}`)
  }
}

async function verifyWandering(win) {
  const page = win.webContents
  const run = code => page.executeJavaScript(code)
  if (await run("matchMedia('(prefers-reduced-motion: reduce)').matches")) return
  await motion(win, 'idle')
  const original = win.getBounds()
  const cursor = screen.getCursorScreenPoint
  const area = screen.getDisplayMatching(original).workArea
  const x = area.x + Math.floor((area.width - original.width) / 2)
  const y = area.y + Math.floor((area.height - original.height) / 2)
  const parked = { x: area.x, y: area.y }
  let point = parked
  screen.getCursorScreenPoint = () => point
  // The pointer capture path is tested above. Drive the same preload
  // bridge directly here to keep the cursor away from the hover shortcuts.
  async function drag(phase) {
    const handled = once(ipcMain, 'pet:drag', { signal: AbortSignal.timeout(3000) })
    await run(`window.deskBandit.drag('${phase}')`)
    assert.equal((await handled)[1], phase)
  }
  try {
    // Shorten only the wait for the next breath cycle, keeping the real
    // animation clock, renderer, IPC and native window movement intact.
    page.send('pet:activity', 'thinking')
    await motion(win, 'think')
    win.setBounds({ ...original, x, y })
    await run(`{
      const timeout = window.setTimeout
      void (window.setTimeout = (fn, ms, ...args) => {
        if (ms >= 3 * 4480 && ms <= 6 * 4480 && ms % 4480 === 0) {
          window.setTimeout = timeout
          return timeout(fn, 100, ...args)
        }
        return timeout(fn, ms, ...args)
      })
    }`)
    page.send('pet:activity', 'idle')
    await motion(win, 'diagonal')
    await until(() => Math.abs(win.getBounds().y - y) > 10, 'Idle wandering never started')
    assert(Math.abs(win.getBounds().x - x) > 8)
    assert(await run("document.querySelector('audio').paused"), 'Automatic wandering must be silent')

    for (const [pose, left, top] of [
      ['clingLeft', area.x, y], ['clingRight', area.x + area.width - original.width, y],
      ['hang', x, area.y], ['peek', x, area.y + area.height - original.height]
    ]) {
      page.send('pet:activity', 'thinking')
      await motion(win, 'think')
      page.send('pet:activity', 'idle')
      await motion(win, 'idle')
      const start = win.getBounds()
      point = { x: start.x + 8, y: start.y + 8 }
      await drag('start')
      point = { x: left + 8, y: top + 8 }
      await drag('move')
      await drag('end')
      point = parked
      await motion(win, pose)
      const end = win.getBounds()
      assert(Math.abs(end.x - left) <= 1 && Math.abs(end.y - top) <= 1)
      await delay(2280)
      const visible = await run(`(() => {
        const c = document.querySelector('.pet canvas')
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let x1 = c.width, x2 = 0, y1 = c.height, y2 = 0
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          if (data[4 * (y * c.width + x) + 3] <= 96) continue
          x1 = Math.min(x1, x)
          x2 = Math.max(x2, x)
          y1 = Math.min(y1, y)
          y2 = Math.max(y2, y)
        }
        const r = c.getBoundingClientRect()
        return { left: r.left + x1 / 2, right: innerWidth - r.left - (x2 + 1) / 2,
          top: r.top + y1 / 2, bottom: innerHeight - r.top - (y2 + 1) / 2,
          width: (x2 - x1) / 2, height: (y2 - y1) / 2 }
      })()`)
      const edge = { clingLeft: 'left', clingRight: 'right', hang: 'top', peek: 'bottom' }[pose]
      assert(Math.abs(visible[edge]) < 2, pose + ' does not meet the edge')
      assert(visible.width > 60 && visible.height > 50)
      if (pose === 'hang' || pose === 'peek') assert(visible.height < 90, 'Body should stay out of sight')
      else assert(visible.width < 95 && visible.height < 125, 'Only the tilted head and paws should peek out')
      await capturePet(win, pose, 0)
    }
    page.send('pet:activity', 'thinking')
    await motion(win, 'think')
    page.send('pet:activity', 'idle')
    await motion(win, 'idle')
  } finally {
    win.setBounds(original)
    screen.getCursorScreenPoint = cursor
  }
}

// The front window can receive every mouse move. Sending mouseMove directly
// to the pet here would bypass the Windows click-through failure entirely.
async function verifyBackgroundHits(win) {
  if (process.platform !== 'win32') return
  const cursor = screen.getCursorScreenPoint
  const ignore = win.setIgnoreMouseEvents
  const { x, y } = win.getContentBounds()
  let point = { x: x + 8, y: y + 7 }
  let ignoring
  screen.getCursorScreenPoint = () => point
  win.setIgnoreMouseEvents = function (value, options) {
    ignore.call(this, value, options)
    ignoring = value
  }
  const buttons = () => win.webContents.executeJavaScript("document.querySelectorAll('.charm-button').length")
  async function move(dx, dy, through) {
    point = { x: x + dx, y: y + dy }
    await until(() => ignoring === through, `Expected click-through=${through} at ${dx},${dy} without mousemove`)
  }
  try {
    await delay(100)
    await move(139, 157, false)
    await until(async () => await buttons() === 7, 'Hover should work while the chat window is in front')
    await delay(460)
    await move(8, 7, true)
    await move(39, 134, false)
    await move(-10, 157, true)
    await until(async () => await buttons() === 0, 'Leaving the window should dismiss shortcuts')
    await move(139, 157, false)
    // A late forwarded move must not override the stationary system cursor.
    ignoring = undefined
    await win.webContents.executeJavaScript("window.dispatchEvent(new MouseEvent('mousemove', {clientX:8,clientY:7}))")
    await until(() => ignoring === false, 'A stale move left the pet click-through')
    await move(48, 157, true)
  } finally {
    screen.getCursorScreenPoint = cursor
    win.setIgnoreMouseEvents = ignore
  }
}

async function verify(win) {
  assert.equal(app.getPath('userData'), expected)
  assert.equal(app.getPath('sessionData'), installed ? expected : join(expected, 'cache'))
  assert.equal(app.getPath('logs'), join(expected, 'logs'))
  assert.equal(app.getPath('crashDumps'), join(expected, 'crashes'))
  const page = win.webContents
  const state = name => until(
    () => page.executeJavaScript(`!!document.querySelector('main.${name}')`),
    `Expected pose: ${name}`
  )
  await state('greet')
  await motion(win, 'greet')
  await sound(win, 'greet')
  assert.match(await page.executeJavaScript('document.body.innerText'), /我是小迪/)
  await capturePet(win, 'greet', 540)
  assert(win.isAlwaysOnTop() && win.isVisible())
  assert.ok(trayMenu, 'Expected a native tray menu')
  assert.equal(await page.executeJavaScript('typeof window.require'), 'undefined')
  assert.equal(await page.executeJavaScript('typeof window.deskBandit.drag'), 'function')
  await page.executeJavaScript("document.querySelector('.chat-link').click()")
  const opened = () => BrowserWindow.getAllWindows().find(w => w !== win && w.isVisible())
  await until(opened, 'Expected greeting shortcut to open chat')
  await verifyBackgroundHits(win)
  opened().close()
  await until(() => BrowserWindow.getAllWindows().length === 1, 'Expected chat to close')

  let interactive
  ipcMain.on('pet:interactive', (event, enabled) => {
    if (event.senderFrame === page.mainFrame) interactive = enabled
  })
  async function move(x, y, expected) {
    page.sendInputEvent({ type: 'mouseMove', x, y })
    await until(() => interactive === expected, `Expected interactive=${expected} at ${x},${y}`)
  }

  // Wait for each IPC transition before injecting the next input.
  await move(139, 157, true)
  for (const type of ['mouseDown', 'mouseUp']) {
    page.sendInputEvent({ type, x: 139, y: 157, button: 'left', clickCount: 1 })
  }
  await state('happy')
  await motion(win, 'happy')
  await sound(win, 'happy')
  await capturePet(win, 'pet', 1000)
  page.send('pet:action', 'pet')
  await sound(win, 'nuzzle')
  page.send('pet:action', 'pet')
  await motion(win, 'giggle')
  await sound(win, 'giggle')
  await move(11, 7, false)
  await move(139, 157, true)
  await move(11, 7, false)

  for (const [action, pose] of [['feed', 'snack'], ['dance', 'dance'], ['sleep', 'sleep'], ['wake', 'greet']]) {
    page.send('pet:action', action)
    await state(pose)
    if (action === 'sleep') {
      await motion(win, 'doze')
      await sound(win, 'doze')
    }
    await motion(win, pose)
    await sound(win, action === 'wake' ? 'wake' : pose)
    // Let the back and tail finish folding before capturing the curled pose.
    await capturePet(win, action, { feed: 420, sleep: 960, wake: 760 }[action] ?? 350)
  }
  // The wake motion starts before the head has risen from the curled pose.
  await delay(680)
  // Inside the canvas bounds but in the transparent margin beside the body.
  await move(139, 157, true)
  await move(48, 157, false)
  await move(139, 157, true)
  let dragPhase
  ipcMain.on('pet:drag', (event, phase) => {
    if (event.senderFrame === page.mainFrame) dragPhase = phase
  })
  page.sendInputEvent({ type: 'mouseDown', x: 139, y: 157, button: 'left', clickCount: 1 })
  await until(() => dragPhase === 'start', 'Expected drag to start')
  page.sendInputEvent({ type: 'mouseMove', x: 166, y: 165, modifiers: ['leftButtonDown'] })
  await motion(win, 'drag')
  await sound(win, 'drag')
  await capturePet(win, 'drag', 255)
  page.sendInputEvent({ type: 'mouseUp', x: 166, y: 165, button: 'left', clickCount: 1 })
  await until(() => dragPhase === 'end', 'Expected release')
  await motion(win, 'greet')
  await until(() => page.executeJavaScript("document.querySelector('audio').paused"), 'Release should stay quiet')

  await verifyDragBounds(win)
  await page.executeJavaScript("window.deskBandit.openChat('album')")
  await until(opened, 'Expected motion album')
  const album = opened().webContents
  const run = code => album.executeJavaScript(code)
  await until(() => run("document.querySelectorAll('.motion-card canvas').length === 12"), 'Missing interaction thumbnails')
  assert.equal(await run("document.querySelector('.motion-card[aria-label=摆爪舞]').innerText.trim()"), '摆爪舞')
  if (process.env.DESKBANDIT_PREVIEW) {
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    await until(async () => {
      const png = (await album.capturePage()).toPNG()
      if (png.length < 12000) return false
      writeFileSync(join(profile, 'album.png'), png)
      return true
    }, 'Expected the album to be painted')
  }
  assert.equal(await run("document.querySelector('.album-scroll').scrollHeight <= document.querySelector('.album-scroll').clientHeight"), true)
  assert.equal(await run("document.querySelectorAll('audio').length"), 0)
  const cards = () => run("Array.from(document.querySelectorAll('.motion-card canvas'), node => node.dataset.motion)")
  for (const name of await cards()) {
    await run(`document.querySelector('.motion-card canvas[data-motion="${name}"]').parentElement.click()`)
    await motion(win, name)
    await sound(win, name)
  }
  await run("document.querySelector('.album-bar button:last-child').click()")
  await motion(win, 'idle')
  await run("document.querySelector('.album-packs button:nth-child(2)').click()")
  await until(() => run("document.querySelectorAll('.motion-card canvas').length === 8"), 'Missing direction thumbnails')
  assert(await run("document.querySelector('.album-scroll').scrollHeight <= document.querySelector('.album-scroll').clientHeight"))
  if (process.env.DESKBANDIT_PREVIEW) {
    await delay(250)
    writeFileSync(join(profile, 'compass.png'), (await album.capturePage()).toPNG())
  }
  const directions = [
    ['scrambleLeft', -1, -1], ['climbUp', 0, -1], ['scrambleRight', 1, -1],
    ['walkLeft', -1, 0], ['walkRight', 1, 0],
    ['skipLeft', -1, 1], ['stepDown', 0, 1], ['skipRight', 1, 1]
  ]
  assert.deepEqual(await cards(), directions.map(([name]) => name))
  const origin = win.getBounds()
  await run("document.querySelector('.compare-walks').click()")
  await until(() => run("Array.from(document.querySelectorAll('.motion-card canvas')).every(c => c.style.transform)"),
    'Compare should animate all eight thumbnails')
  assert(await run(`Array.from(document.querySelectorAll('.motion-card canvas')).every(c => {
    const box = c.getBoundingClientRect()
    const label = c.nextElementSibling.getBoundingClientRect()
    return box.bottom - box.height * 0.035 <= label.top
  })`), 'Paws should clear the thumbnail labels')
  await delay(820)
  assert.deepEqual(win.getBounds(), origin, 'Comparing thumbnails should not move the pet')
  await motion(win, 'idle')
  await run("document.querySelector('.compare-walks').click()")
  for (const [name, x, y] of directions) {
    win.setBounds(origin)
    const start = win.getBounds()
    await run(`document.querySelector('.motion-card canvas[data-motion="${name}"]').parentElement.click()`)
    await motion(win, name)
    await sound(win, 'walk')
    await until(() => {
      const next = win.getBounds()
      const dx = next.x - start.x, dy = next.y - start.y
      return (x ? dx * x >= 5 : Math.abs(dx) <= 1) && (y ? dy * y >= 5 : Math.abs(dy) <= 1)
    }, 'Wrong direction for ' + name)
    if (name === 'walkLeft') {
      await until(() => Math.abs(win.getBounds().x - start.x) >= 20, 'Walk did not move the pet window')
      const away = win.getBounds()
      assert(Math.abs(away.y - start.y) <= 1 && Math.abs(away.width - start.width) <= 1)
      await delay(3600)
      await motion(win, 'idle')
      const end = win.getBounds()
      assert((end.x - start.x) / (away.x - start.x) > 1, 'A completed walk must stay at its destination')
      await run("window.banditChat.preview('walkRight')")
      await until(() => Math.abs(win.getBounds().x - end.x) >= 20, 'Walk did not restart')
      await run("window.banditChat.preview('idle')")
      await motion(win, 'idle')
      const stopped = win.getBounds()
      await delay(430)
      assert.deepEqual(win.getBounds(), stopped, 'A stopped walk must not continue moving')
      assert(Math.abs(stopped.x - end.x) >= 19, 'Interrupting a walk must not snap back')
    }
    await run("window.banditChat.preview('idle')")
    await motion(win, 'idle')
  }
  await run("document.querySelector('.album-packs button:last-child').click()")
  await until(() => run("document.querySelectorAll('.motion-card canvas').length === 6"), 'Missing rest thumbnails')
  assert(await run("document.querySelector('.album-scroll').scrollHeight <= document.querySelector('.album-scroll').clientHeight"))
  if (process.env.DESKBANDIT_PREVIEW) {
    await delay(250)
    writeFileSync(join(profile, 'wander.png'), (await album.capturePage()).toPNG())
  }
  for (const name of await cards()) {
    await run(`document.querySelector('.motion-card canvas[data-motion="${name}"]').parentElement.click()`)
    await motion(win, name)
    if (['clingLeft', 'clingRight', 'hang', 'peek'].includes(name)) {
      await until(() => page.executeJavaScript("document.querySelector('audio').paused"), 'Edge rests should be silent')
    } else await sound(win, name)
  }
  await page.executeJavaScript("document.querySelector('audio').addEventListener('playing', () => window.replayed = true, {once:true})")
  await run("document.querySelector('.motion-card[aria-pressed=true]').click()")
  await until(() => page.executeJavaScript('window.replayed'), 'Replaying the same pose should restart the sound')
  const stopped = () => run("!document.querySelector('.motion-card[aria-pressed=true]') && document.querySelector('.album-bar button:last-child').disabled")
  clickTray('隐藏小迪')
  await until(() => page.executeJavaScript("document.hidden && document.querySelector('audio').paused"), 'Hiding should stop the wash')
  await until(stopped, 'Hiding the pet should stop its album card')
  clickTray('显示小迪')
  await motion(win, 'idle')
  await run("document.querySelector('.motion-card[aria-label=伸懒腰]').click()")
  await motion(win, 'stretch')
  await until(() => run("document.querySelector('.motion-card[aria-label=伸懒腰]').ariaPressed === 'true'"), 'Missing stretch preview')
  page.send('pet:action', 'pet')
  await motion(win, 'happy')
  await until(stopped, 'Patting the pet should cancel the preview in both windows')
  await run("document.querySelector('[aria-label=台词演示]').click()")
  await motion(win, 'surprise')
  await sound(win, 'wake')
  assert.match(await page.executeJavaScript("document.querySelector('.speech').textContent"), /你听见了吗/)
  await run("document.querySelector('.album-bar button:last-child').click()")
  await motion(win, 'idle')
  await until(() => page.executeJavaScript("document.querySelector('audio').paused"), 'Stop should silence the preview')
  await run("window.banditChat.preview('toString')")
  await delay(120)
  await motion(win, 'idle')
  page.send('pet:action', 'feed', 2)
  await sound(win, 'snack', true)
  assert.equal(await page.executeJavaScript("document.querySelector('audio').duration"), 1.6)
  page.send('pet:action', 'dance', 3)
  await sound(win, 'dance', true)
  assert.equal(await page.executeJavaScript("document.querySelector('audio').duration"), 5)
  clickTray('隐藏小迪')
  await until(() => page.executeJavaScript("document.hidden && document.querySelector('audio').paused"), 'Hiding should stop looping sound')
  assert.ok(opened(), 'Hiding the pet should leave the album open')
  tray.emit('right-click')
  assert.ok(!win.isVisible(), 'Opening the menu should leave the pet hidden')
  clickTray('显示小迪')
  assert.ok(win.isVisible())
  clickTray('隐藏小迪')
  tray.emit('click')
  assert.ok(win.isVisible(), 'Left click should still show the pet')
  clickTray('隐藏小迪')
  await run("window.banditChat.preview('sleep')")
  await sound(win, 'sleep')
  await run("window.banditChat.preview('idle')")
  await motion(win, 'idle')
  for (const [activity, pose] of [['thinking','think'], ['replying','reply'], ['done','proud'], ['error','shy'], ['idle','idle']]) {
    page.send('pet:activity', activity)
    await motion(win, pose)
    if (pose !== 'idle') await sound(win, pose)
  }
  await page.executeJavaScript("window.deskBandit.openChat()")
  await until(() => run("!document.querySelector('.album') && !!document.querySelector('[name=baseURL]')"), 'Return to setup')
  opened().close()
  await until(() => !opened(), 'Expected panel to close')
}

app.once('browser-window-created', (_, win) => {
  // Decode and play the actual files without broadcasting the test suite.
  win.webContents.setAudioMuted(true)
  win.once('show', async () => {
    try {
      await verify(win)
      await require('./shortcuts.cjs')(win, { profile, until, motion, sound, clickTray })
      await verifyWandering(win)
      await verifyChat(win)
      console.log('DeskBandit desktop checks passed')
      clearTimeout(timeout)
      win.close()
    } catch (error) {
      for (const opened of BrowserWindow.getAllWindows()) {
        console.error('Window state', opened.id, opened.isVisible(), opened.webContents.isLoading(), opened.webContents.getURL())
      }
      console.error(error)
      app.exit(1)
    }
  })
})
require(app.isPackaged ? '../subject.asar/out/main/index.js' : '../out/main/index.js')
