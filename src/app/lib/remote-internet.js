// Viewer side of Internet signaling. The broker pairs two outbound sockets.
// The inner TLS session binds the desktop login to the web server's viewer.
import tls from 'node:tls'
import { Duplex } from 'node:stream'
import { once } from 'node:events'
import WebSocket from 'ws'
import * as trust from './remote-trust.js'
import { getAgentCAOptions } from './system-ca.js'
import { viewerLogin } from './remote-viewer-login.js'

const official = 'remote.electerm.org'
const protocol = 'electerm-remote/internet/1'
const dualProtocol = 'electerm-remote/internet/2'
const options = { minVersion: 'TLSv1.3', ALPNProtocols: [dualProtocol, protocol] }
const staticRoom = /^[a-f0-9]{64}$/
const roomId = /^[a-f0-9]{32}$/
const disconnected = { messageKey: 'remotePeerDisconnected' }
const failed = { messageKey: 'remoteAuthenticationFailed' }
const timeout = { messageKey: 'remoteTimedOut' }
// Only forward known categories and bounded numbers from a custom broker.
// Never display a server-supplied close reason or URL as a trusted notice.
function limitReason (code, reason, seconds) {
  const [, kind, raw] = /^([a-z]+)(?::([1-9]\d{0,6}))?$/.exec(String(reason)) || []
  const amount = Number(raw) || undefined
  switch (code) {
    case 4400:
      if (['bytes', 'frames', 'buffer', 'limit'].includes(kind)) return { limit: kind, amount }
      break
    case 4401: return { limit: 'expired', amount: seconds || amount }
    case 4408:
      return { limit: ['invitation', 'setup', 'hello'].includes(kind) ? kind : 'timeout', amount }
    case 4420: return { limit: 'daily', amount }
    case 4429: return { limit: ['waiting', 'connections'].includes(kind) ? kind : 'sessions', amount }
    case 4503: return { limit: 'meter' }
    case 1009: return { limit: 'size' }
  }
}

function checkSdp (sdp) {
  if (typeof sdp !== 'string' || sdp.length > 64 * 1024 || !sdp.startsWith('v=0\r\n')) {
    throw new Error('Invalid session description.')
  }
  return sdp
}

function endpoint (address) {
  if (address === 'official') return { host: official, port: 443 }
  const server = trust.parseRemoteServer(address)
  if (!server) throw new Error('Enter an IPv4 address or hostname and an optional port.')
  return server
}

function iceConfiguration (list) {
  if (!Array.isArray(list) || list.length > 8) throw new Error('Invalid ICE configuration.')
  return list.map(({ urls, username, credential }) => {
    if (!Array.isArray(urls) || urls.length > 8 || !urls.every(url =>
      typeof url === 'string' && /^(stun|turn|turns):[a-z0-9.-]{1,253}:\d{1,5}(\?transport=(tcp|udp))?$/i.test(url))) {
      throw new Error('Invalid ICE server.')
    }
    if (username === undefined && credential === undefined) return { urls }
    if (typeof username !== 'string' || typeof credential !== 'string' ||
      username.length > 512 || credential.length > 512) throw new Error('Invalid ICE credentials.')
    return { urls, username, credential }
  })
}

export function createInternetViewer (address, notify, expected) {
  const { host, port } = endpoint(address)
  const server = host + ':' + port
  const scheme = host === '127.0.0.1' ? 'ws' : 'wss'
  if (expected != null && expected !== '' && (!trust.canPinRemoteServer(host) || !trust.isRemoteFingerprint(expected))) {
    throw new Error('Invalid remote server fingerprint.')
  }
  const controller = new AbortController()
  let pending, pin
  let ws, tunnel, peer, timer, watchdog, limit, seconds, login
  let closed = false
  let authenticated = false
  let exchanged = false
  let active = false
  let started = false
  const notices = new Set()

  function close (reason) {
    if (closed) return
    closed = true
    controller.abort()
    pending = null
    clearTimeout(timer)
    clearTimeout(watchdog)
    clearTimeout(limit)
    peer?.destroy()
    tunnel?.destroy()
    ws?.close()
    notify('closed', reason || disconnected)
  }

  function deadline (ms, reason = timeout) {
    clearTimeout(timer)
    timer = setTimeout(() => close(reason), ms)
  }

  function heartbeat () {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => close(disconnected), 45000)
  }

  function send (message) {
    if (!closed) peer.write(JSON.stringify(message) + '\n')
  }

  async function negotiate (iceServers) {
    tunnel = new Duplex({
      read () {},
      write (data, encoding, done) {
        ws.send(data, { binary: true }, done)
      }
    })
    tunnel.on('error', () => close(disconnected))
    peer = tls.connect({ ...options, socket: tunnel, rejectUnauthorized: false })
    await once(peer, 'secureConnect')
    if (closed) return peer.destroy()
    if (!options.ALPNProtocols.includes(peer.alpnProtocol)) return close(failed)
    const dual = peer.alpnProtocol === dualProtocol
    send(login.start(dual))
    let step = 0
    let buffer = ''
    peer.setEncoding('utf8')
    for await (const chunk of peer) {
      buffer += chunk
      if (buffer.length > 128 * 1024) return close(failed)
      while (!closed && buffer.includes('\n')) {
        const end = buffer.indexOf('\n')
        const message = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        if (step === 0) {
          login = login.finish(peer, message)
          send(login.request)
        } else if (step === 1) {
          login.check(message)
          login = null
          notify('offerNeeded', iceServers)
          authenticated = true
        } else if (step === 2) {
          notify('answer', checkSdp(message))
        } else {
          if (!message || typeof message.candidate !== 'string' || message.candidate.length > 4096) return close(failed)
          notify('candidate', message)
        }
        step++
      }
    }
    close(disconnected)
  }

  async function open (hello) {
    if (closed) return
    if (!trust.canPinRemoteServer(host)) return upgrade(hello, scheme === 'wss' ? getAgentCAOptions() : {})
    deadline(15000)
    const peer = await trust.inspect(host, port, controller.signal)
    const saved = await trust.lookup(server)
    if (closed) return
    if (saved && expected && saved !== expected) throw new Error('Invitation fingerprint conflicts with the trusted server. Ask the host for a verified link.')
    pin = saved || expected
    if (!peer.authorized && !pin) {
      pending = { fingerprint: peer.fingerprint, hello }
      deadline(120000)
      notify('verifyServer', { server, fingerprint: peer.fingerprint })
      return
    }
    upgrade(hello, trust.verifiedOptions(peer, pin))
  }

  async function approve (fingerprint) {
    if (!pending || pending.fingerprint !== fingerprint || closed) return
    const { hello } = pending
    pending = null
    try {
      // The broker can renew its certificate while the prompt is open.
      // Verify the current leaf against the key the user actually saw.
      deadline(15000)
      const peer = await trust.inspect(host, port, controller.signal)
      if (closed) return
      const verification = trust.verifiedOptions(peer, fingerprint)
      await trust.change(server, fingerprint)
      pin = fingerprint
      if (!closed) upgrade(hello, verification)
    } catch (err) { close(err.message) }
  }

  function upgrade (hello, verification, refreshed = false) {
    if (closed) return
    deadline(15000)
    let opened = false
    const socket = new WebSocket(scheme + '://' + server + '/v1', {
      ...verification, perMessageDeflate: false, maxPayload: 128 * 1024, handshakeTimeout: 10000
    })
    ws = socket
    socket.on('open', async () => {
      opened = true
      try {
        // A different window may have confirmed a key during the handshake.
        const current = trust.canPinRemoteServer(host) && await trust.lookup(server)
        if (current && current !== pin) return close('The trusted server fingerprint changed. Reconnect to verify it.')
        if (closed) return
        heartbeat()
        socket.send(JSON.stringify({ ...hello, notices: true }))
      } catch (err) { close(err.message) }
    })
    socket.on('ping', heartbeat)
    socket.on('close', (code, reason) => {
      if (ws !== socket) return
      if (code === 4409) return close('This host is already connected. Try again later.')
      if (code === 4404 && staticRoom.test(hello.room)) return close('Host offline. Ask the host to start sharing on this server.')
      if (code === 4404) return close('Invitation unavailable. Ask the host for a new invitation.')
      close(limitReason(code, reason, seconds) || (tunnel && !authenticated ? failed : disconnected))
    })
    socket.on('unexpected-response', (req, res) => {
      res.destroy()
      if (res.statusCode !== 429) return close('Remote server connection failed. HTTP ' + res.statusCode)
      const [kind, number] = String(res.headers['x-electerm-limit']).split(':')
      const amount = /^[1-9]\d{0,6}$/.test(number) ? Number(number) : undefined
      close({ limit: kind === 'connections' ? 'ipConnections' : 'rate', amount })
    })
    socket.on('error', async err => {
      if (closed || ws !== socket) return
      if (opened || refreshed || !verification?.allowPartialTrustChain || !trust.untrustedLeaf(err.code)) {
        return close('Remote server connection failed. ' + err.message)
      }
      // The leaf used as the trust anchor may have been renewed since the
      // probe. Retry once with a fresh leaf, still requiring the original key.
      ws = null
      try {
        const current = await trust.inspect(host, port, controller.signal)
        upgrade(hello, trust.verifiedOptions(current, pin), true)
      } catch (err) { close(err.message) }
    })
    socket.on('message', data => {
      try {
        if (closed) return
        if (Buffer.isBuffer(data) && tunnel) return tunnel.push(data)
        if (typeof data !== 'string' || data.length > 16384) return close(disconnected)
        const msg = JSON.parse(data)
        if (msg.type === 'notice' && tunnel) {
          if (!['bandwidth', 'allocations', 'relayCapacity'].includes(msg.limit) || notices.has(msg.limit)) return
          notices.add(msg.limit)
          const amount = Number.isInteger(msg.amount) && msg.amount > 0 && msg.amount <= 1000000 ? msg.amount : undefined
          notify('notice', { limit: msg.limit, amount })
          return
        }
        if (msg.type === 'started' && active && !started) {
          started = true
          clearTimeout(timer)
          limit = setTimeout(() => close({ limit: 'expired', amount: seconds }), seconds * 1000)
          notify('lease', seconds)
          return
        }
        if (tunnel || !Number.isInteger(msg.seconds) || msg.seconds < 1 || msg.seconds > 86400) return close(disconnected)
        seconds = host === official ? Math.min(msg.seconds, 300) : msg.seconds
        if (msg.type === 'paired') {
          deadline(60000, { limit: 'setup', amount: 60 })
          negotiate(iceConfiguration(msg.iceServers)).catch(() => close(authenticated ? disconnected : failed))
        } else close(disconnected)
      } catch { close(disconnected) }
    })
  }

  async function connect (room, password) {
    if (typeof room !== 'string' || (!roomId.test(room) && !staticRoom.test(room))) throw new Error('Invalid invitation.')
    login = await viewerLogin(password)
    await open({ type: 'join', room })
  }

  function description (sdp) {
    if (authenticated && !exchanged) {
      send(checkSdp(sdp))
      exchanged = true
    }
  }

  return {
    server,
    approve,
    connect,
    close,
    offer: description,
    candidate (data) {
      if (!data || typeof data.candidate !== 'string' || data.candidate.length > 4096) throw new Error('Invalid ICE candidate.')
      if (exchanged) send(data)
    },
    active () {
      if (!closed && exchanged && !active) {
        active = true
        ws.send(JSON.stringify({ type: 'active' }))
      }
    }
  }
}
