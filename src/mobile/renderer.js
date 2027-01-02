// Native and development builds use the web renderer transformations directly.
// Keep the published renderer and any developer checkout untouched.
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import remoteViewer from '../build/remote-viewer.js'
import webViewport from '../build/web-viewport.js'

export function mobileRenderer (clientDir) {
  return [
    webViewport(clientDir),
    remoteViewer(clientDir),
    {
      name: 'mobile-vnc-clipboard',
      enforce: 'pre',
      resolveId (source, importer) {
        if (source === './clipboard-sync.js' && importer?.endsWith('/vnc/vnc-session.jsx')) {
          return resolve('src/client/web-components/vnc-clipboard.ts')
        }
      }
    }
  ]
}

// Only local renderer builds need a scratch copy for native renderer overrides.
export async function withLocalClient (overrides, build) {
  const local = process.env.ELECTERM_CLIENT_DIR
  if (!local) return build()
  const target = mkdtempSync(resolve('src/client/electerm-react-local-'))
  try {
    const source = resolve(local)
    if (existsSync(resolve(source, 'components/electerm-remote/peer.ts'))) {
      // Use the same TS -> JS/JSX conversion as @electerm/electerm-react.
      // The Vite hooks and native overrides target its published module paths.
      const stage = resolve(source, '../build/bin/stage-client-package.js')
      if (!existsSync(stage)) throw new Error('ELECTERM_CLIENT_DIR needs an Electerm checkout or a compiled renderer.')
      const { default: stageClientPackage } = await import(pathToFileURL(stage).href)
      await stageClientPackage(source, target)
    } else {
      cpSync(source, target, { recursive: true })
    }
    if (existsSync(overrides)) cpSync(overrides, target, { recursive: true })
    return await build(target)
  } finally {
    rmSync(target, { recursive: true, force: true })
  }
}
