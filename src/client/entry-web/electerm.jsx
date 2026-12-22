import { createRoot } from 'react-dom/client'
import '../../../node_modules/antd/dist/reset.css'
// import '../electerm-react/common/trzsz'
import '@fontsource/maple-mono/index.css'
import Main from '../web-components/web-main'
import message from '../electerm-react/components/common/message.jsx'

// The renderer reads window.pre at import time. Bind the toast here so
// the bridge can load first without pulling in shared React components.
window.et.showErrorMessage = text => message.error(text)

const rootElement = document.getElementById('container')
const root = createRoot(rootElement)

root.render(<Main />)
