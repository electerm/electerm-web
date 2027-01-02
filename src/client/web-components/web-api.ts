import { webLaunch } from './web-launch.ts'
import { onRemoteDesktop, remoteViewer, remoteViewerActivity, remoteViewerError } from './remote-viewer.ts'

type IpcHandler = (event: object, payload: unknown) => void

// A same-origin server path has to carry the optional sub-path the app is
// served under (BASE_PATH, e.g. /electerm). One helper, so a new absolute path
// added anywhere in the client does not silently break sub-path deployments.
// Absolute urls (another origin) are left alone.
window.et.url = (url = '') => {
  const base = window.et.basePath || ''
  if (!base || !url.startsWith('/') || url.startsWith(base + '/')) {
    return url
  }
  return base + url
}

// Server -> client events: the web counterpart of the desktop app's ipc
// listeners. The desktop main process pushes on `ipcOnEvent(name, cb)`; here the
// same name arrives as a {type: name, payload} message on the common socket.
const ipcHandlers = new Map<string, Set<IpcHandler>>()
let commonWs: CommonSocket | undefined
const initTime = window.et.initTime ?? Date.now()
let loadTime: number | undefined

function onCommonWsMessage (e: { data: unknown }) {
  if (typeof e.data !== 'string' || e.data.charAt(0) !== '{') {
    return
  }
  let msg
  try {
    msg = JSON.parse(e.data)
  } catch (err) {
    return
  }
  if (typeof msg?.type !== 'string') return
  const list = ipcHandlers.get(msg.type)
  if (!list || !list.size) {
    return
  }
  const payload = Object.prototype.hasOwnProperty.call(msg, 'payload')
    ? msg.payload
    : msg
  list.forEach(fn => {
    try {
      fn({}, payload)
    } catch (err) {
      console.error(`ipc event ${msg.type} handler fails:`, err)
    }
  })
}

function bindCommonWs (ws?: CommonSocket) {
  if (!ws || ws === commonWs) {
    return
  }
  if (commonWs) {
    try {
      commonWs.removeEventListener('message', onCommonWsMessage)
    } catch (e) {}
  }
  commonWs = ws
  keepEveryListener(ws)
  ws.addEventListener('message', onCommonWsMessage)
}

// The shared client re-registers only its *last* listener when a persistent
// socket reconnects (`addEventListener()` with no argument, see
// electerm-react/common/ws.js): the worker builds a fresh listener map on the
// new socket, so every earlier listener -- the MCP bridge among them -- was
// silently dropped for good. Remember the ones we see and replay them all on
// that no-argument call.
function keepEveryListener (ws: CommonSocket) {
  if (typeof ws.addEventListener !== 'function') {
    return
  }
  const registered = new Map<SocketListener, string>()
  if (typeof ws.cb === 'function') {
    registered.set(ws.cb, 'message')
  }
  const add = ws.addEventListener
  const remove = ws.removeEventListener
  ws.removeEventListener = function (type, cb) {
    if (registered.get(cb) === type) registered.delete(cb)
    return remove.call(this, type, cb)
  }
  ws.addEventListener = function (...args) {
    if (!args.length) {
      // reconnect: restore every listener we know about, not just the last
      registered.forEach((type, cb) => {
        try {
          add.call(this, type, cb)
        } catch (e) {
          console.error('Failed to restore ws listener:', e)
        }
      })
      return
    }
    const [type = 'message', cb = this.cb] = args
    if (!cb || registered.has(cb)) return
    registered.set(cb, type)
    return add.call(this, type, cb)
  }
}

// The shared client assigns `window.et.commonWs` once its socket is open
// (electerm-react/common/fetch-from-server.js), which can be after a handler is
// registered. Hook the assignment instead of polling for it.
try {
  Object.defineProperty(window.et, 'commonWs', {
    configurable: true,
    enumerable: true,
    get: () => commonWs,
    set: bindCommonWs
  })
} catch (e) {
  console.error('Failed to hook window.et.commonWs:', e)
}

function dialog<T> (type: 'openDialog' | 'saveDialog', data: DialogOptions, cancelled: T) {
  const name = type === 'saveDialog' ? 'SaveDialog' : 'Dialog'
  return new Promise<T>(resolve => {
    function receive (event: MessageEvent) {
      if (event.source !== window) return
      const reply = event.data?.type
      if (reply !== 'handle' + name && reply !== 'close' + name) return
      window.removeEventListener('message', receive)
      resolve(reply === 'handle' + name ? event.data.data : cancelled)
    }
    window.addEventListener('message', receive)
    window.postMessage({ type, data }, window.location.origin)
  })
}

// Logout returns an HTTP response and closes each session socket. Both paths
// can request navigation before the first reload has replaced this document.
let sessionClosed = false
function sessionEnded () {
  if (sessionClosed) return
  sessionClosed = true
  // The session has already been revoked. The renderer's exit confirmation
  // would let a user cancel the reload and stay on a disconnected page.
  window.onbeforeunload = null
  window.location.reload()
}

export const api = {
  sessionEnded,
  onRemoteDesktop,
  remoteViewerActivity,
  remoteViewerError,
  fetch: (url: string, options: RequestInit = {}) => {
    return window.fetch(window.et.url(url), options)
      .then(res => {
        if (res.status > 304) {
          return res.json()
            .catch(() => ({}))
            .then(data => {
              throw new Error(data.error || `Request failed (${res.status})`)
            })
        }
        return res
      })
  },
  getZoomFactor: () => Number(document.documentElement.style.zoom) || 1,
  layoutRect: (element: Element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const zoom = api.getZoomFactor()
    return new DOMRect(x / zoom, y / zoom, width / zoom, height / zoom)
  },
  setZoomFactor: (factor: number) => {
    if (!Number.isFinite(factor) || factor <= 0 || factor === api.getZoomFactor()) return
    document.documentElement.style.zoom = String(factor)
    document.documentElement.style.setProperty('--web-surface-zoom', String(1 / factor))
    window.dispatchEvent(new Event('resize'))
  },
  openDialog: (opts: DialogOptions) =>
    dialog<string[] | { fileName: string, fileContent: string } | false>('openDialog', opts, false),
  saveDialog: (opts: DialogOptions) => dialog('saveDialog', opts, { canceled: true, filePath: '' }),
  ipcOnEvent: (event: string, cb: IpcHandler) => {
    if (typeof event !== 'string' || typeof cb !== 'function') {
      return
    }
    const list = ipcHandlers.get(event) || new Set<IpcHandler>()
    list.add(cb)
    ipcHandlers.set(event, list)
    bindCommonWs(commonWs)
  },
  ipcOffEvent: (event: string, cb: IpcHandler) => {
    const list = ipcHandlers.get(event)
    if (!list) {
      return
    }
    list.delete(cb)
    if (!list.size) {
      ipcHandlers.delete(event)
    }
  },
  runGlobalAsync: async (func: string, ...args: unknown[]) => {
    if (func === 'remoteDesktop') return remoteViewer(String(args[0]), String(args[1]), args[2])
    if (func === 'getScreenSize') return { width: window.screen.width, height: window.screen.height }
    if (func === 'setWindowSize') return
    if (func === 'initCommandLine') {
      return webLaunch(window.location.search)
    } else if (func === 'setTitle') {
      document.title = String(args[0])
      return
    } else if (func === 'focusWindow') {
      // Notification clicks already call window.focus() in the browser.
      return
    } else if (func === 'openNewInstance') {
      return window.open(String(args[0]), '_blank')
    } else if (func === 'closeApp') {
      return window.close()
    } else if (func === 'restart') {
      return window.location.reload()
    }
    return window.wsFetch({
      action: 'runSync',
      args,
      func
    })
  },
  sendMcpResponse: (data: object) => {
    window.et.commonWs?.s({
      type: 'mcp-response-back',
      ...data
    })
  },
  runSync: (func: string, ...args: unknown[]) => {
    if (func === 'isMaximized' || func === 'isSystemTitleBar') {
      return false
    } else if (func === 'isSecondInstance') {
      return false
    } else if (func === 'windowMove') {
      return false
    } else if (func === 'getLoadTime') {
      return { initTime, loadTime }
    } else if (func === 'setLoadTime') {
      if (typeof args[0] === 'number') loadTime = args[0]
      return
    } else if (func === 'getInitTime') {
      return initTime
    } else if (func === 'nodePtyCheck') {
      return window.et.hasNodePty
    }
    return window.wsFetch({
      action: 'runSync',
      args,
      func
    })
  }
}

window.api = api
