import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

// Enable only the viewer in the npm renderer. The host sidebar, settings,
// screen capture and desktop menu remain behind their normal web guards.
export default function remoteViewer () {
  const components = normalizePath(resolve(cwd, 'src/client/electerm-react/components')) + '/'
  const changes = new Map([
    ['bookmark-form/config/electerm-remote.js', ['desktopOnly: true', 'desktopOnly: false']],
    // An external invitation is invisible to the synchronous in-app cache.
    // The menu's Paste action reads the clipboard only when the user clicks.
    ['common/input-context-menu.jsx', [
      'disabled: !hasClipboard || isReadOnly',
      "disabled: isReadOnly || !(hasClipboard || (element.closest('.quick-connect-input') && navigator.clipboard?.readText))"
    ]],
    // The WebRTC data channel bypasses the app's authenticated sockets.
    ['electerm-remote/peer.js', [
      'channel.send(JSON.stringify(message))',
      "channel.send(JSON.stringify(message))\n    if (message.type !== 'release') window.api.remoteViewerActivity(id)"
    ]],
    ['session/session.jsx', [
      `if (type === terminalRemoteType && window.et.isWebApp) {
                return <div className='pd2' role='alert'>{e('openBookmarkInDesktop')}</div>`,
      `if (type === terminalRemoteType && window.api.remoteViewerError()) {
                return <div className='pd2' role='alert'>{window.api.remoteViewerError()}</div>`
    ]],
    // Only the list of explicitly trusted brokers belongs in web settings.
    ['setting-panel/settings-page.jsx', [
      '{showReset && visibleSections.length === sections.length && <Button',
      `{!terminal && !searching && <ViewerTrust hideIP={config.hideIP}/>}
            {showReset && visibleSections.length === sections.length && <Button`
    ]],
    // The keyboard belongs to the browser computer, not the Node server.
    ['electerm-remote/viewer-input.js', ['import { isMac } from "../../common/platform.js"', "import { isMacJs as isMac } from '../../common/platform.js'"]]
  ])
  return {
    name: 'electerm-remote-viewer',
    enforce: 'pre',
    transform (code, id) {
      if (!id.startsWith(components)) return
      const change = changes.get(id.slice(components.length))
      if (!change) return
      const [anchor, replacement] = change
      if (code.split(anchor).length !== 2) this.error(`Electerm Remote viewer hook did not match ${id}`)
      if (id.endsWith('/settings-page.jsx')) {
        code = "import ViewerTrust from '../../../web-components/viewer-trust.tsx'\n" + code
      }
      return code.replace(anchor, replacement)
    }
  }
}
