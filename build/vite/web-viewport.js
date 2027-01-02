import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

function layoutRect (element) {
  return [`${element}.getBoundingClientRect()`, `window.api.layoutRect(${element})`]
}

function viewportSize (count = 1) {
  return [
    ['window.innerWidth', 'window.store.innerWidth', count],
    ['window.innerHeight', 'window.store.height', count]
  ]
}

function layoutPixels (value) {
  return [value, `(${value}) / window.api.getZoomFactor()`]
}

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
      layoutPixels('e.clientX - row.getBoundingClientRect().left')
    ]],
    ['components/common/input-context-menu.jsx', [
      layoutPixels('event.clientX'), layoutPixels('event.clientY')
    ]],
    ['components/terminal/unix-timestamp-tooltip.jsx', [
      layoutPixels('e.clientX'), layoutPixels('e.clientY')
    ]],
    ['components/tabs/add-btn.jsx', [layoutRect('this.addBtnRef.current'), ...viewportSize()]],
    ['components/tabs/add-btn-menu.jsx', viewportSize()],
    ['components/terminal/mixins/term-suggestions.js', [layoutRect('termElement')]],
    ['components/terminal/terminal-command-dropdown.jsx', viewportSize(2)],
    // scrollTop, CSS offsets and measured row sizes are in layout pixels.
    ['components/setting-panel/settings-page.jsx', [layoutRect('target'), layoutRect('header.current')]],
    ['components/sftp/list-table-ui.jsx', [layoutRect('content'), layoutRect('section')]],
    ['components/sftp/file-item.jsx', [layoutPixels('windowHeight - clientY')]],
    ['components/footer/cmd-history.jsx', [
      layoutRect('panel'), layoutRect('row'), layoutRect('el'),
      ['window.innerHeight', 'window.store.height']
    ]],
    ['components/quick-commands/qm-run-status.jsx', [
      ['el.getBoundingClientRect().width', 'window.api.layoutRect(el).width']
    ]],
    ['components/terminal/shortcut-bar-keyboard.js', [
      ['Math.ceil(covered)', 'Math.ceil(covered / window.api.getZoomFactor())']
    ]],
    ['common/touch-drag.js', [
      ['touch.clientX}px', 'touch.clientX / window.api.getZoomFactor()}px'],
      ['touch.clientY}px', 'touch.clientY / window.api.getZoomFactor()}px']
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
