import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

// Browser CSS zoom changes layout pixels, but viewport media queries and
// client coordinates stay in browser pixels. Adapt only the renderer code
// crossing that boundary. Keep percentage drags relative to the original rect.
export default function webViewport () {
  const client = normalizePath(resolve(cwd, 'src/client/electerm-react')) + '/'
  const changes = new Map([
    ['components/setting-panel/setting-wrap.styl', [
      ['@media (max-width: 800px)', ':where(.web-narrow-settings)']
    ]],
    ['components/ai/ai-config.styl', [
      ['@media (min-width: 801px)', ':where(html:not(.web-narrow-settings)) &']
    ]],
    ['components/common/drag-handle.jsx', [
      ["unit === '%' ? 100 / total : 1", "unit === '%' ? 100 / total : 1 / window.api.getZoomFactor()"]
    ]],
    ['components/tabs/tab-strip-drag.js', [
      ['e.clientX - row.getBoundingClientRect().left', '(e.clientX - row.getBoundingClientRect().left) / window.api.getZoomFactor()']
    ]],
    ['components/common/input-context-menu.jsx', [
      ['x: event.clientX, y: event.clientY', 'x: event.clientX / window.api.getZoomFactor(), y: event.clientY / window.api.getZoomFactor()']
    ]],
    ['components/terminal/unix-timestamp-tooltip.jsx', [
      ['this._mouseX = e.clientX', 'this._mouseX = e.clientX / window.api.getZoomFactor()'],
      ['this._mouseY = e.clientY', 'this._mouseY = e.clientY / window.api.getZoomFactor()']
    ]],
    ['components/tabs/add-btn.jsx', [
      ['this.addBtnRef.current.getBoundingClientRect()', 'window.api.layoutRect(this.addBtnRef.current)'],
      ['window.innerWidth', 'window.store.innerWidth'],
      ['window.innerHeight', 'window.store.height']
    ]],
    ['components/tabs/add-btn-menu.jsx', [
      ['window.innerWidth', 'window.store.innerWidth'],
      ['window.innerHeight', 'window.store.height']
    ]],
    ['components/terminal/mixins/term-suggestions.js', [
      ['termElement.getBoundingClientRect()', 'window.api.layoutRect(termElement)']
    ]],
    ['components/terminal/terminal-command-dropdown.jsx', [
      ['window.innerWidth', 'window.store.innerWidth', 2],
      ['window.innerHeight', 'window.store.height', 2]
    ]]
  ])
  return {
    name: 'web-viewport',
    enforce: 'pre',
    resolveId (source, importer) {
      // Both live terminals and paused views use the renderer's lazy loader.
      if (source === '@xterm/xterm' && importer?.endsWith('/terminal/xterm-loader.js')) {
        return resolve(cwd, 'src/client/web-components/web-xterm.ts')
      }
    },
    transform (code, id) {
      if (!id.startsWith(client)) return
      const edits = changes.get(id.slice(client.length))
      if (!edits) return
      for (const [anchor, replacement, count = 1] of edits) {
        if (code.split(anchor).length !== count + 1) this.error(`Web viewport hook did not match ${id}: ${anchor}`)
        code = code.replaceAll(anchor, replacement)
      }
      return code
    }
  }
}
