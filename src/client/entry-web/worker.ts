/**
 * web worker
 */

interface SocketConfig {
  host?: string
  port?: string | number
  server?: string
  basePath?: string
}

type WorkerRequest =
  | { action: 'init-url', url: string }
  | { action: 'create', id: string, persist: boolean, args: [string, string, string, SocketConfig] }
  | { action: 'once' | 'removeEventListener', id: string, wsId: string }
  | { action: 'addEventListener', id: string, wsId: string, type: 'message' }
  | { action: 'close', wsId: string }
  | { action: 's', wsId: string, args: [unknown] }

type Handler = (event: MessageEvent) => void
interface Socket extends WebSocket {
  listeners: Map<string, Handler>
  onceDisposers: Map<string, () => void>
  once(callback: (data: unknown) => void, id: string): void
  backlog: unknown[]
  buffer?: Handler
}

const sockets = new Map<string, Socket>()
let currentUrl = ''

// Where the ws has to connect: origin, scheme and path prefix, from the page url
// the main thread handed over (or an explicit `server`). That url also carries
// the sub-path the app is served under (BASE_PATH), and its query string/hash
// must not leak into the socket url, so it is parsed here, not string-patched.
function wsTarget (config: SocketConfig) {
  const { host, port, server = '', basePath = '' } = config
  const raw = currentUrl || server
  if (!raw) {
    return { origin: `${host}:${port}`, path: basePath, secure: false }
  }
  try {
    const u = new URL(raw)
    return {
      origin: u.host,
      path: u.pathname.replace(/\/+$/, '') || basePath,
      secure: u.protocol === 'https:'
    }
  } catch (e) {
    return {
      origin: raw.replace(/^https?:\/\//, '').replace(/\/+$/, ''),
      path: basePath,
      secure: raw.startsWith('https')
    }
  }
}

function createWs (type: string, id: string, sftpId = '', config: SocketConfig) {
  const { origin, path, secure } = wsTarget(config)
  const pre = secure ? 'wss' : 'ws'
  const wsUrl = `${pre}://${origin}${path}/${type}/${id}?sftpId=${sftpId}`
  const ws = new WebSocket(wsUrl) as Socket
  ws.listeners = new Map()
  // Buffer incoming messages until at least one `message` listener is
  // registered. Nothing else listens on this socket before the client sends
  // an `addEventListener` action, so anything the server sends in that window
  // is otherwise dropped on the floor — e.g. the `session-interactive` prompt
  // sent during SSH host-key verification on a first connect, which leaves the
  // connection hanging forever waiting for an answer that never arrives.
  ws.backlog = []
  ws.buffer = event => ws.backlog.push(event.data)
  ws.addEventListener('message', ws.buffer)
  // Pending one-shot listeners by message id. A prompt (MFA code, host key
  // trust) can be taken back before it is ever answered -- the server then
  // sends `session-interactive-close` for that id -- and a retried prompt
  // re-registers, so without a way to drop the old listener every abandoned
  // prompt would leave one behind on this long-lived socket.
  ws.onceDisposers = new Map()
  // Returns a disposer, same contract as the server-side ws.once.
  ws.once = (callback, id) => {
    // Re-registering the same id replaces the old listener instead of stacking
    // a second one on top of it.
    const previous = ws.onceDisposers.get(id)
    if (previous) {
      previous()
    }
    let func: Handler | null
    const dispose = () => {
      if (!func) {
        return
      }
      ws.removeEventListener('message', func)
      func = null
      if (ws.onceDisposers.get(id) === dispose) {
        ws.onceDisposers.delete(id)
      }
    }
    func = (evt) => {
      const arg = JSON.parse(evt.data)
      if (id !== arg.id) {
        return
      }
      dispose()
      callback(arg)
    }
    ws.onceDisposers.set(id, dispose)
    ws.addEventListener('message', func)
    return dispose
  }
  return new Promise<Socket | null>(resolve => {
    ws.onclose = event => {
      resolve(null)
      for (const dispose of ws.onceDisposers.values()) dispose()
      if (event.code === 4001) {
        send({ action: 'session-ended' })
        return
      }
      // A duplicate or late close must not take down a newer connection.
      if (sockets.has(id) && sockets.get(id) !== ws) return
      sockets.delete(id)
      send({ id, action: 'close' })
    }
    ws.onopen = () => {
      if (sockets.has(id)) {
        ws.close()
        resolve(null)
      } else {
        sockets.set(id, ws)
        resolve(ws)
      }
    }
  })
}

function send (data: object) {
  self.postMessage(data)
}

async function onMsg (event: MessageEvent<WorkerRequest>) {
  const request = event.data
  if (request.action === 'init-url') {
    currentUrl = request.url
    return
  }
  if (request.action === 'create') {
    const { action, id, persist, args } = request
    if (!sockets.has(id)) await createWs(...args)
    if (sockets.has(id)) send({ action, id, persist })
    return
  }

  const { wsId } = request
  const ws = sockets.get(wsId)
  if (!ws) return
  if (request.action === 'close') return ws.close()
  if (request.action === 's') return ws.send(JSON.stringify(request.args[0]))

  const { id } = request
  if (request.action === 'once') {
    ws.once(data => send({ id, wsId, data }), id)
    return
  }
  const previous = ws.listeners.get(id)
  if (previous) {
    ws.removeEventListener('message', previous)
    ws.listeners.delete(id)
  }
  if (request.action === 'removeEventListener') {
    ws.onceDisposers.get(id)?.()
    return
  }
  const forward = (data: unknown) => send({ wsId, id, data: { data } })
  const listener: Handler = event => forward(event.data)
  ws.listeners.set(id, listener)
  ws.addEventListener('message', listener)
  // Keep the initial backlog briefly so a second listener can also see it.
  ws.backlog.forEach(forward)
  if (ws.buffer) {
    ws.removeEventListener('message', ws.buffer)
    delete ws.buffer
    setTimeout(() => { ws.backlog = [] }, 5000)
  }
}

self.addEventListener('message', onMsg)
setTimeout(() => {
  send({
    action: 'worker-init'
  })
}, 10)
