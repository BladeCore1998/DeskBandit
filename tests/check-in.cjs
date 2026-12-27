// Exercise a real cold start with only a synthetic, explicitly allowed event.
// An unreachable endpoint ensures the bubble never depends on a completion.
const { app } = require('electron')
const { DatabaseSync } = require('node:sqlite')
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const assert = require('node:assert/strict')

const parent = join(__dirname, '../out/test-profile')
mkdirSync(parent, { recursive: true })
const root = mkdtempSync(join(parent, 'check-in-'))
process.env.DESKBANDIT_TEST_ROOT = root
const data = join(root, 'data')
mkdirSync(data)
app.setPath('appData', root)
const config = { baseURL: 'http://127.0.0.1:1/v1', model: 'test-chat', sharePet: false }
writeFileSync(join(data, 'config.json'), JSON.stringify(config))
const scope = JSON.stringify([config.baseURL, config.model])
const now = new Date()
const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - 1)).toISOString().slice(0, 10)
const db = new DatabaseSync(join(data, 'deskbandit.db'))
db.exec('CREATE TABLE notebooks (scope TEXT PRIMARY KEY, data TEXT NOT NULL)')
db.prepare('INSERT INTO notebooks VALUES (?, ?)').run(scope, JSON.stringify({
  sequence: 2,
  notes: [
    { id: 1, kind: 'event', date, keyword: '毕业', text: '不应显示', checkIn: false },
    { id: 2, kind: 'event', date, keyword: '面试', text: '这里还有个人细节', checkIn: true }
  ]
}))

const timeout = setTimeout(() => { console.error('No startup greeting'); app.exit(1) }, 25000)
app.once('browser-window-created', (_, pet) => {
  pet.webContents.setAudioMuted(true)
  pet.once('show', async () => {
    try {
      const speech = () => pet.webContents.executeJavaScript("document.querySelector('.speech-text')?.textContent")
      while (!(await speech())?.includes('面试')) await delay(60)
      assert.equal(await speech(), '上次说的「面试」后来怎么样啦？')
      const saved = JSON.parse(db.prepare('SELECT data FROM notebooks WHERE scope=?').get(scope).data)
      assert.equal(saved.notes[0].asked, undefined)
      assert.equal(saved.notes[1].asked, true)
      assert.equal(db.prepare('SELECT COUNT(*) AS total FROM chat_turns').get().total, 0)
      if (process.env.DESKBANDIT_PREVIEW) {
        await delay(1500)
        writeFileSync(join(parent, 'check-in.png'), (await pet.webContents.capturePage()).toPNG())
      }
      db.close()
      clearTimeout(timeout)
      console.log('Confirmed an offline startup greeting without disclosing the note or creating a chat turn.')
      pet.close()
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
})
require('../out/main/index.js')
