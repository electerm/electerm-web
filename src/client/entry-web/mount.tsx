import { createRoot } from 'react-dom/client'
import '../../../node_modules/antd/dist/reset.css'
import '@fontsource/maple-mono/index.css'
import Main from '../web-components/web-main'
import message from '../electerm-react/components/common/message.jsx'
import { startupPalette } from '../web-components/startup-theme.ts'

// The renderer reads window.pre at import time. Bind the toast here so
// the bridge can load first without pulling in shared React components.
window.et.showErrorMessage = text => message.error(text)

// Keep just the last palette in this tab for the next pre-authentication paint.
window.addEventListener('pagehide', () => {
  try {
    if (!window.store?.configLoaded) return
    const palette = startupPalette(window.store.getUiThemeConfig())
    window.sessionStorage.setItem('electermWebTheme:' + (window.et.basePath || ''), JSON.stringify(palette))
  } catch { /* Browser storage can be disabled. */ }
})

export function mount (wrap?: (app: React.ReactElement) => React.ReactElement) {
  const rootElement = document.getElementById('container')
  if (!rootElement) throw new Error('Missing app container')
  const app = <Main />
  createRoot(rootElement).render(wrap ? wrap(app) : app)
}
