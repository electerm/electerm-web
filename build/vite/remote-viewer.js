import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

// Enable only the viewer in the npm renderer. The host sidebar, settings,
// screen capture and desktop menu remain behind their normal web guards.
export default function remoteViewer () {
  const components = normalizePath(resolve(cwd, 'src/client/electerm-react/components')) + '/'
  const changes = new Map([
    ['bookmark-form/config/electerm-remote.js', ['desktopOnly: true', 'desktopOnly: false']],
    ['session/session.jsx', [
      `if (type === terminalRemoteType && window.et.isWebApp) {
        return <div className='pd2' role='alert'>{e('openBookmarkInDesktop')}</div>`,
      `if (type === terminalRemoteType && window.api.remoteViewerError()) {
        return <div className='pd2' role='alert'>{window.api.remoteViewerError()}</div>`
    ]],
    // The keyboard belongs to the browser computer, not the Node server.
    ['electerm-remote/viewer-input.js', ["import { isMac } from '../../common/platform.js'", "import { isMacJs as isMac } from '../../common/platform.js'"]]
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
      return code.replace(anchor, replacement)
    }
  }
}
