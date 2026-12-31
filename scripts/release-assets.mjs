import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readFile, writeFile, open, copyFile, mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { chunks, managedPath, names, newer, readIndex, readManifest, sha256 } from '../src/main/update/format.mts'

export async function managedFiles(dir) {
  const files = []
  for (const item of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) {
      if (!item.isDirectory()) throw new Error('Unexpected link in build')
      continue
    }
    const path = join(item.parentPath, item.name).slice(dir.length + 1).replaceAll('\\', '/')
    if (!managedPath(path)) throw new Error('Unexpected distribution path ' + path)
    files.push(path)
  }
  return files.sort()
}

export async function makeTarget(version, mode, source, output) {
  const portable = mode === 'portable'
  const { file, index } = names(version, mode)
  const paths = portable ? await managedFiles(source) : ['installer.exe']
  const dest = join(output, file)
  const stream = portable ? await open(dest, 'w') : null
  if (!portable) await copyFile(source, dest)
  let size = 0
  const files = []
  try {
    for (const path of paths) {
      const blocks = []
      const digest = createHash('sha512')
      for await (const bytes of chunks(portable ? join(source, path) : dest)) {
        digest.update(bytes)
        const data = portable ? deflateRawSync(bytes, { level: 6 }) : bytes
        if (stream) await stream.writeFile(data)
        blocks.push({ hash: sha256(bytes), size: bytes.length, packed: data.length })
        size += data.length
      }
      files.push({ path, sha512: digest.digest('hex'), blocks })
    }
  } finally { await stream?.close() }
  const bytes = gzipSync(JSON.stringify(files))
  const target = { file, size, index, indexHash: sha256(bytes) }
  readIndex(bytes, target, mode)
  await writeFile(join(output, index), bytes)
  return target
}

export async function publishFiles(version, key, publicKey, output, notes) {
  const privateKey = createPrivateKey({ key: Buffer.from(key, 'base64'), type: 'pkcs8', format: 'der' })
  const installer = names(version, 'installed').file
  const portable = names(version, 'portable').file.replace(/\.bin$/, '.zip')
  await mkdir(output, { recursive: true })
  const meta = (await readFile('release/latest.yml', 'utf8')).replaceAll('\r\n', '\n')
  const installerHash = createHash('sha512').update(await readFile(join('release', installer))).digest('base64')
  if (!meta.includes('version: ' + version + '\n') || !meta.includes('sha512: ' + installerHash)) {
    throw new Error('latest.yml does not match this build')
  }
  for (const file of ['latest.yml', installer + '.blockmap', portable]) {
    await copyFile(join('release', file), join(output, file))
  }
  const installed = await makeTarget(version, 'installed', join('release', installer), output)
  const portableTarget = await makeTarget(version, 'portable', join('out', 'packaging', 'portable', 'win-unpacked'), output)
  const data = Buffer.from(JSON.stringify({ schema: 1, version, notes, installed, portable: portableTarget }))
  const signature = sign(null, data, privateKey)
  readManifest(data, signature, publicKey)
  await writeFile(join(output, 'manifest.json'), data)
  await writeFile(join(output, 'manifest.sig'), signature)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const rehearsal = process.argv[2] === '--signed-rehearsal' &&
    process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.GITHUB_REF === 'refs/heads/main'
  if (!newer(version, '0.0.0') || (!rehearsal && process.env.GITHUB_REF_NAME && process.env.GITHUB_REF_NAME !== 'v' + version)) {
    throw new Error('Release tag must match v' + version)
  }
  const key = process.env.DESKBANDIT_UPDATE_KEY
  if (!key) throw new Error('Missing DESKBANDIT_UPDATE_KEY')
  const pub = await readFile('out/update-public.pem', 'utf8')
  const notes = await readFile('docs/release-notes.md', 'utf8')
  await publishFiles(version, key, pub, join('out', 'releases', version), notes.trim().slice(0, 2000))
}
