// Local/Actions rehearsal only. The disposable key never enters the publish step.
import { generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const key = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
function run(args, signing = false) {
  execFileSync(process.execPath, args, {
    stdio: 'inherit', windowsHide: true,
    env: { ...process.env, DESKBANDIT_RELEASE: '1', GITHUB_REF_NAME: '', DESKBANDIT_UPDATE_KEY: signing ? key : '' }
  })
}
run(['scripts/update-key.mjs', 'public'], true)
run(['scripts/package.mjs', 'portable'])
run(['scripts/package.mjs', 'installer'])
run(['scripts/release-assets.mjs'], true)
