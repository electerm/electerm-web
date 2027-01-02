import { prepareLogin } from './remote-login.ts'

export interface ViewerLogin {
  credentials: { password: string } | { requests: string[] }
  finish?(response: unknown): { finishLoginRequest: string, sessionKey: string, temporary: boolean }
}

// The shared viewer owns the RTCPeerConnection. This bridge implements only
// its outgoing signaling calls, with one browser socket per peer.
interface Viewer {
  ws: WebSocket
  stop(reason?: unknown): void
  nextActivity: number
}
type Listener = (event: { id: string, type: string, value: unknown }) => void
const viewers = new Map<string, Viewer>()
const listeners = new Set<Listener>()

export function remoteViewerError () {
  if (!window.isSecureContext) return 'Open Electerm Web over HTTPS or on localhost to use Electerm Remote.'
  if (!window.crypto?.randomUUID || !window.RTCPeerConnection) return 'Electerm Remote requires a browser with WebRTC support.'
  return ''
}

export function onRemoteDesktop (listener: Listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Count actual WebRTC input towards the web session's idle timeout. Never
// forward the input itself or keep a passive viewer signed in with a timer.
export function remoteViewerActivity (id: string) {
  const viewer = viewers.get(id)
  if (!viewer || viewer.ws.readyState !== 1) return
  const now = performance.now()
  if (now < viewer.nextActivity) return
  viewer.nextActivity = now + 30000
  viewer.ws.send('activity')
}

export function remoteViewer (action: string, id: string, data?: unknown) {
  // Browser focus is already handled by the viewer's input listeners.
  if (action === 'focus') return
  if (action === 'stop') return viewers.get(id)?.stop()
  if (action === 'trustedServers') {
    return window.wsFetch({ action: 'runSync', func: 'trustedRemoteServers', args: [] })
  }
  if (action === 'forgetServer') {
    return window.wsFetch({ action: 'runSync', func: 'forgetRemoteServer', args: [data] })
      .then(() => window.dispatchEvent(new CustomEvent('remote-trust-change')))
  }
  if (['trustServer', 'offer', 'candidate', 'active'].includes(action)) {
    const viewer = viewers.get(id)
    if (!viewer || viewer.ws.readyState !== 1) throw new Error('Electerm Remote is disconnected.')
    viewer.ws.send(JSON.stringify({ action, value: data }))
    return
  }
  if (action !== 'connect') throw new Error('Electerm Remote hosting is unavailable in the web app.')
  const error = remoteViewerError()
  if (error) throw new Error(error)
  if (viewers.has(id)) throw new Error('Electerm Remote is already connected.')

  if (!data || typeof data !== 'object' || !('password' in data)) throw new Error('Invalid viewer request.')
  const { password } = data
  if (!password || typeof password !== 'string' || password.length > 256) throw new Error('Enter a remote password.')
  let request
  if ('room' in data && 'server' in data) {
    const remoteFingerprint = 'remoteFingerprint' in data ? data.remoteFingerprint : undefined
    request = { action, server: data.server, room: data.room, remoteFingerprint }
  } else if ('host' in data && 'port' in data && 'sdp' in data) {
    request = { action, host: data.host, port: data.port, sdp: data.sdp }
  } else {
    throw new Error('Invalid viewer request.')
  }
  const internet = 'room' in request
  const url = window.et.buildWsUrl('', undefined, null, 'connect', 'remote-viewer')
  const ws = new window.WebSocket(url)
  const timer = setTimeout(() => stop({ messageKey: 'remoteTimedOut' }), internet ? 210000 : 50000)
  const viewer = { ws, stop, nextActivity: Infinity }
  viewers.set(id, viewer)

  function notify (type: string, value: unknown) {
    for (const listener of listeners) listener({ id, type, value })
  }

  function stop (reason?: unknown) {
    if (viewers.get(id) !== viewer) return
    viewers.delete(id)
    clearTimeout(timer)
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
    ws.close()
    if (reason) notify('closed', reason)
  }

  let finishLogin: ViewerLogin['finish']
  ws.onopen = async () => {
    ws.onopen = null
    try {
      const login = await prepareLogin(password)
      if (viewers.get(id) !== viewer) return
      finishLogin = login.finish
      ws.send(JSON.stringify({ ...request, ...login.credentials }))
    } catch {
      stop({ messageKey: 'remoteAuthenticationFailed' })
    }
  }
  ws.onclose = ws.onerror = () => stop({ messageKey: 'connectionEnded' })
  ws.onmessage = event => {
    let message
    try { message = JSON.parse(event.data) } catch {}
    if (message?.type === 'challenge' && finishLogin) {
      const finish = finishLogin
      finishLogin = undefined
      try {
        return ws.send(JSON.stringify({ action: 'finish', ...finish(message.value) }))
      } catch {
        return stop({ messageKey: 'remoteAuthenticationFailed' })
      }
    }
    if (message?.type === 'answer' && typeof message.value === 'string') {
      clearTimeout(timer)
      viewer.nextActivity = 0
      notify('answer', message.value)
    } else if (internet && ['offerNeeded', 'candidate', 'notice', 'lease', 'verifyServer'].includes(message?.type)) {
      notify(message.type, message.value)
    } else if (message?.type === 'closed' && message.value) {
      stop(message.value)
    } else {
      stop({ messageKey: 'connectionEnded' })
    }
  }
}
