import { isIPv4 } from 'node:net'
import { connect } from 'node:tls'
import { createInternetViewer } from '../lib/remote-internet.js'
import { isMobileApp } from '../lib/install-src.js'
import { viewerLogin, webViewLogin } from '../lib/remote-viewer-login.js'

const dual = 'electerm-remote/3'
const protocols = [dual, 'electerm-remote/2']
const maxSize = 64 * 1024

function validSdp (sdp) {
  return typeof sdp === 'string' && sdp.length <= maxSize && sdp.startsWith('v=0\r\n')
}

// The desktop protocol exchanges one newline-delimited JSON message at a time.
// Leave the authenticated socket open after the answer to track disconnects.
function exchange (peer, next, fail) {
  let data = ''
  peer.setEncoding('utf8')
  peer.setKeepAlive(true, 10000)
  peer.on('data', async chunk => {
    data += chunk
    if (!next || data.length > maxSize) return fail()
    if (!data.includes('\n')) return
    try {
      const message = JSON.parse(data)
      data = ''
      // No second reply is valid while the WebView is processing a challenge.
      const handle = next
      next = null
      next = await handle(message)
    } catch {
      fail()
    }
  })
}

// One authenticated browser socket owns exactly one outgoing connection.
// No global session lookup, host commands or desktop input go through Node.
export function remoteViewer (ws, req) {
  let socket, timeout, retry, heartbeat, internet
  let finishLogin
  let started = false
  let closed = false
  const disconnected = { messageKey: 'remotePeerDisconnected' }
  const authFailed = { messageKey: 'remoteAuthenticationFailed' }

  function close (value) {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    clearTimeout(retry)
    clearInterval(heartbeat)
    finishLogin?.(null)
    finishLogin = null
    internet?.close()
    socket?.destroy()
    if (ws.readyState === 1) {
      if (value) ws.send(JSON.stringify({ type: 'closed', value }))
      ws.close()
    }
  }

  function deadline (ms) {
    clearTimeout(timeout)
    timeout = setTimeout(() => close({ messageKey: 'remoteTimedOut' }), ms)
  }

  function acceptAnswer (sdp) {
    if (closed || ws.readyState !== 1) return close()
    if (!validSdp(sdp)) return close('Invalid Electerm Remote answer.')
    notify('answer', sdp)
  }

  function notify (type, value) {
    if (closed || ws.readyState !== 1) return close()
    if (type === 'closed') return close(value)
    ws.send(JSON.stringify({ type, value }))
    if (type !== 'answer') return
    clearTimeout(timeout)
    // Media and input travel directly between peers. Keep idle reverse
    // proxies from dropping signaling and release a vanished browser's slot.
    let alive = true
    ws.on('pong', () => { alive = true })
    heartbeat = setInterval(() => {
      if (!alive || ws.readyState !== 1) return close()
      alive = false
      ws.ping()
    }, 25000)
  }

  function credentials ({ password, requests }) {
    if (!isMobileApp) return viewerLogin(password)
    return webViewLogin(requests, challenge => new Promise(resolve => {
      finishLogin = resolve
      notify('challenge', challenge)
    }))
  }

  function dial (host, port, sdp, login, attempt = 0) {
    if (closed || ws.readyState !== 1) return close()
    let connected = false
    let authenticated = false
    // Electerm uses an ephemeral certificate. Authenticate the peer with
    // OPAQUE bound to this TLS session before disclosing the WebRTC offer.
    const peer = connect({
      host, port, minVersion: 'TLSv1.3', ALPNProtocols: protocols, rejectUnauthorized: false
    })
    socket = peer
    const send = value => peer.write(JSON.stringify(value) + '\n')
    peer.once('secureConnect', () => {
      if (closed) return
      connected = true
      if (!protocols.includes(peer.alpnProtocol)) return close('Not an Electerm Remote host.')
      try {
        send(login.start(peer.alpnProtocol === dual))
      } catch {
        return close(authFailed)
      }
      exchange(peer, async response => {
        const result = await login.finish(peer, response)
        if (closed) return
        login = null
        send(result.request)
        return proof => {
          result.check(proof)
          authenticated = true
          deadline(30000)
          send(sdp)
          return acceptAnswer
        }
      }, () => close(authenticated ? disconnected : authFailed))
    })
    peer.once('close', () => {
      if (socket === peer) close(authenticated ? disconnected : authFailed)
    })
    peer.on('error', err => {
      if (closed || socket !== peer) return
      // On reload the desktop may still be releasing its previous listener.
      // Retry refused connections only, never a login.
      if (!connected && err.code === 'ECONNREFUSED' && attempt < 4) {
        socket = null
        retry = setTimeout(() => dial(host, port, sdp, login, attempt + 1), 200 * 2 ** attempt)
        return
      }
      close(connected ? (authenticated ? disconnected : authFailed) : 'Could not connect to the Electerm Remote host.')
    })
  }

  ws.on('close', () => close())
  ws.on('error', () => close())
  // verifyClient has already verified the origin and the app session.
  const origin = new URL(req.headers.origin)
  const local = ['localhost', '[::1]'].includes(origin.hostname) ||
    (isIPv4(origin.hostname) && origin.hostname.startsWith('127.'))
  if (origin.protocol !== 'https:' && !local) return close('Electerm Remote requires HTTPS or localhost.')
  deadline(15000)
  ws.on('message', async raw => {
    if (closed) return
    // trackSocket already updates the session's last-used time.
    if (heartbeat && raw === 'activity') return
    if (typeof raw !== 'string' || raw.length > maxSize * 2) return close('Invalid viewer request.')
    try {
      const message = JSON.parse(raw)
      const { action, host, port, sdp, server, room, remoteFingerprint, value } = message
      if (action === 'finish' && finishLogin) {
        const finish = finishLogin
        finishLogin = null
        return finish(message)
      }
      if (internet) {
        if (action === 'trustServer') return await internet.approve(value)
        if (action === 'offer') return internet.offer(value)
        if (action === 'candidate') return internet.candidate(value)
        if (action === 'active') return internet.active()
        return close('Invalid viewer request.')
      }
      if (started || action !== 'connect') return close('Invalid viewer request.')
      started = true
      if (room !== undefined) {
        internet = createInternetViewer(server, notify, remoteFingerprint)
        const login = await credentials(message)
        if (closed) return
        clearTimeout(timeout)
        await internet.connect(room, login)
        return
      }
      if (!validSdp(sdp)) return close('Invalid viewer request.')
      if (typeof host !== 'string' || !isIPv4(host) || !/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.)/.test(host)) {
        return close({ messageKey: 'remotePrivateIpRequired' })
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) return close('Invalid Electerm Remote port.')
      const login = await credentials(message)
      dial(host, port, sdp, login)
    } catch (error) {
      close(internet && !(error instanceof SyntaxError) ? error.message : authFailed)
    }
  })
}
