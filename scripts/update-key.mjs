import { execFileSync } from 'node:child_process'
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { repository } from '../src/main/update/format.mts'

const name = 'DESKBANDIT_UPDATE_KEY'
const command = process.argv[2]
if (command === 'setup') {
  // Do not rotate a key in use. Old clients pin the original public key.
  const args = ['--repo', repository]
  const existing = JSON.parse(execFileSync('gh', ['secret', 'list', ...args, '--json', 'name'], { encoding: 'utf8' }))
  if (existing.some(s => s.name === name)) throw new Error(name + ' already exists. Refusing to rotate it.')
  const pair = generateKeyPairSync('ed25519')
  const secret = pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  execFileSync('gh', ['secret', 'set', name, ...args], { input: secret, stdio: ['pipe', 'inherit', 'inherit'] })
  console.log('Configured ' + name + ' for ' + repository + '. Keep this secret unchanged.')
} else if (command === 'public') {
  if (!process.env[name]) throw new Error('Configure ' + name + ' before releasing.')
  const key = createPrivateKey({ key: Buffer.from(process.env[name], 'base64'), type: 'pkcs8', format: 'der' })
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected Ed25519 key')
  mkdirSync('out', { recursive: true })
  writeFileSync('out/update-public.pem', createPublicKey(key).export({ type: 'spki', format: 'pem' }))
} else {
  throw new Error('Expected setup or public')
}
