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
  | { action: 's', wsId: string, args: [{ action?: string, uid?: string, id?: string }] }

type Handler = (event: MessageEvent) => void
interface Socket extends WebSocket {
  listeners: Map<string, Handler>
  expect(id: string): void
  once(id: string): void
  cancel(id: string): void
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
  // A prompt or progress update can arrive before the renderer subscribes.
  // SFTP uses one-shot replies exclusively and never drains a push backlog.
  ws.backlog = []
  if (type !== 'sftp') {
    ws.buffer = event => ws.backlog.push(event.data)
    ws.addEventListener('message', ws.buffer)
  }

  // Parse each response once regardless of the number of pending calls.
  // A file request can precede its 'once' message. Keep only the expected
  // reply until that listener arrives, including for very fast local servers.
  const pending = new Map<string, { listening: boolean, reply?: object }>()
  function onReply (event: MessageEvent) {
    const reply = JSON.parse(event.data)
    const slot = pending.get(reply?.id)
    if (!slot) return
    if (slot.listening) deliver(reply.id, reply)
    else slot.reply = reply
  }
  function deliver (replyId: string, data: object) {
    ws.cancel(replyId)
    send({ id: replyId, wsId: id, data })
  }
  ws.expect = replyId => {
    if (pending.size === 0) ws.addEventListener('message', onReply)
    if (!pending.has(replyId)) pending.set(replyId, { listening: false })
  }
  ws.once = replyId => {
    const early = pending.get(replyId)?.reply
    if (early) return deliver(replyId, early)
    if (pending.size === 0) ws.addEventListener('message', onReply)
    pending.set(replyId, { listening: true })
  }
  ws.cancel = replyId => {
    if (pending.delete(replyId) && pending.size === 0) ws.removeEventListener('message', onReply)
  }
  return new Promise<Socket | null>(resolve => {
    ws.onclose = event => {
      resolve(null)
      pending.clear()
      ws.removeEventListener('message', onReply)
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
  if (request.action === 's') {
    const message = request.args[0]
    if (message.action === 'sftp-func' && message.uid) ws.expect(message.uid)
    if (message.action === 'transfer-new' && message.id) {
      ws.expect('transfer:end:' + message.id)
      ws.expect('transfer:err:' + message.id)
    }
    return ws.send(JSON.stringify(message))
  }

  const { id } = request
  if (request.action === 'once') return ws.once(id)
  const previous = ws.listeners.get(id)
  if (previous) {
    ws.removeEventListener('message', previous)
    ws.listeners.delete(id)
  }
  if (request.action === 'removeEventListener') {
    ws.cancel(id)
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

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  onMsg(event).catch(error => {
    // A blocked WebSocket constructor throws before a close event can fire.
    const { data } = event
    if (data.action === 'create') send({ action: 'close', id: data.id })
    else console.error('Worker message failed', error)
  })
})
setTimeout(() => {
  send({
    action: 'worker-init'
  })
}, 10)
