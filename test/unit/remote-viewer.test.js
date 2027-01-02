import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import https from 'node:https'
import { connect } from 'node:net'
import { createInterface } from 'node:readline'
import { createServer } from 'node:tls'
import { test } from 'node:test'
import * as opaque from '@serenity-kit/opaque'
import express from 'express'
import forge from 'node-forge'
import WebSocket from 'ws'
import { createBrowserAuth } from '../../src/app/lib/browser-auth.js'
import * as trust from '../../src/app/lib/remote-trust.js'
import { wsRoutes } from '../../src/app/routes/ws.js'
import { stripBasePath } from '../../src/app/server/base-path.js'
import { onRemoteDesktop, remoteViewer, remoteViewerActivity, remoteViewerError } from '../../src/client/web-components/remote-viewer.ts'

const host = '127.0.0.1'
const offer = 'v=0\r\ns=browser\r\n'
const answer = 'v=0\r\ns=desktop\r\n'
const password = 'viewer test fixture'
const userIdentifier = 'electerm-remote'

async function webApp (t) {
  const app = express()
  const base = '/app'
  const auth = createBrowserAuth({ HOST: host, ENABLE_AUTH: '1', SERVER_PASS: 'fixture' }, base)
  app.use(stripBasePath(base), express.json())
  app.post('/login', auth.login)
  app.post('/logout', auth.logout)
  app.get('/status', auth.requireSession, (req, res) => res.sendStatus(200))
  wsRoutes(app, auth)
  const web = app.listen(0, host)
  await once(web, 'listening')
  t.after(() => {
    for (const socket of app.getWss().clients) socket.terminate()
    web.close()
  })
  const authority = host + ':' + web.address().port
  const origin = 'http://' + authority
  const url = 'ws://' + authority + base + '/remote-viewer/connect'
  const login = await fetch(origin + base + '/login', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'fixture' })
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const options = { origin, headers: { cookie } }
  globalThis.window = {
    isSecureContext: true,
    crypto: globalThis.crypto,
    RTCPeerConnection: class {},
    et: {
      buildWsUrl: (_, port, token, id, type) => 'ws://' + authority + base + '/' + type + '/' + id
    },
    WebSocket: class extends WebSocket {
      constructor (target) {
        assert.equal(target, url)
        super(target, options)
      }
    }
  }
  t.after(() => { delete globalThis.window })
  return {
    sockets: app.getWss().clients,
    status: async () => (await fetch(origin + base + '/status', { headers: { cookie } })).status,
    url,
    origin,
    options,
    logout: () => fetch(origin + base + '/logout', { method: 'POST', headers: { origin, cookie } })
  }
}

// Test-only desktop protocol fixture. No screen capture, input or stored keys.
function registration (password) {
  const serverSetup = opaque.server.createSetup()
  const { clientRegistrationState, registrationRequest } = opaque.client.startRegistration({ password })
  const { registrationResponse } = opaque.server.createRegistrationResponse({ serverSetup, userIdentifier, registrationRequest })
  const { registrationRecord } = opaque.client.finishRegistration({ password, clientRegistrationState, registrationResponse })
  return { serverSetup, userIdentifier, registrationRecord }
}

function certificate ({ issuer, ca = false } = {}) {
  const { pki, md } = forge
  const { privateKey, publicKey } = pki.rsa.generateKeyPair(2048)
  const cert = pki.createCertificate()
  cert.publicKey = publicKey
  cert.validity.notAfter.setDate(cert.validity.notBefore.getDate() + 1)
  cert.setSubject([{ name: 'commonName', value: ca ? 'test root' : 'test desktop' }])
  cert.setIssuer(issuer ? pki.certificateFromPem(issuer.cert).subject.attributes : cert.subject.attributes)
  cert.setExtensions([
    { name: 'basicConstraints', cA: ca },
    { name: 'subjectAltName', altNames: [{ type: 7, ip: host }] }
  ])
  cert.sign(issuer ? pki.privateKeyFromPem(issuer.key) : privateKey, md.sha256.create())
  return { key: pki.privateKeyToPem(privateKey), cert: pki.certificateToPem(cert) }
}

async function desktop (t, records, credentials, protocol) {
  const dual = records.length === 2
  const ALPNProtocols = [protocol || (dual ? 'electerm-remote/3' : 'electerm-remote/2')]
  const server = createServer({ ...credentials, minVersion: 'TLSv1.3', ALPNProtocols })
  const peers = new Set()
  server.on('connection', peer => peers.add(peer))
  server.listen(0, host)
  await once(server, 'listening')
  t.after(() => {
    server.close()
    for (const peer of peers) peer.destroy()
  })
  async function accept () {
    const [peer] = await once(server, 'secureConnection')
    const closed = once(peer, 'close')
    const reader = createInterface({ input: peer })[Symbol.asyncIterator]()
    const read = async () => JSON.parse((await reader.next()).value)
    const send = value => peer.write(JSON.stringify(value) + '\n')
    const start = await read()
    const logins = records.map((record, i) => opaque.server.startLogin({
      ...record,
      startLoginRequest: dual ? start[i] : start
    }))
    send(dual ? logins.map(l => l.loginResponse) : logins[0].loginResponse)
    const { temporary, viewerProof, finishLoginRequest } = await read()
    const { serverLoginState } = logins[temporary ? 1 : 0]
    const { sessionKey } = opaque.server.finishLogin({ serverLoginState, finishLoginRequest })
    const proof = role => createHmac('sha256', Buffer.from(sessionKey, 'base64url'))
      .update(role).update(peer.exportKeyingMaterial(32, 'EXPORTER-Electerm-Remote-v2')).digest('base64url')
    assert.equal(viewerProof, proof('viewer'))
    return { peer, closed, send, read, reader, temporary, response: proof('host') }
  }
  return { port: server.address().port, accept }
}

test('web viewer authenticates static and temporary passwords, scopes tabs and disconnects on logout', { timeout: 20000 }, async t => {
  const { logout } = await webApp(t)
  await opaque.ready
  const cert = certificate()
  const record = registration(password)
  const first = await desktop(t, [record], cert)
  const second = await desktop(t, [registration('other fixture password'), record], cert)
  const received = []
  const events = new EventTarget()
  const unsubscribe = onRemoteDesktop(message => {
    received.push(message)
    events.dispatchEvent(new Event(message.id))
  })
  t.after(unsubscribe)
  for (const [id, server] of [['first', first], ['second', second]]) {
    const accepting = server.accept()
    remoteViewer('connect', id, { host, port: server.port, sdp: offer, password })
    const session = await accepting
    assert.equal(session.temporary, id === 'second')
    session.send(session.response)
    assert.equal(await session.read(), offer)
    const delivered = once(events, id)
    session.send(answer)
    await delivered
    assert.deepEqual(received.at(-1), { id, type: 'answer', value: answer })
    server.closed = session.closed
  }
  remoteViewer('focus', 'first', true)
  remoteViewer('stop', 'first')
  await first.closed
  assert.equal(received.length, 2)
  const disconnected = once(events, 'second')
  assert.equal((await logout()).status, 204)
  await Promise.all([second.closed, disconnected])
  assert.equal(received.at(-1).type, 'closed')
})

test('WebRTC input refreshes the app session while an idle viewer still expires', { timeout: 10000 }, async t => {
  const { status, sockets } = await webApp(t)
  await opaque.ready
  const server = await desktop(t, [registration(password)], certificate())
  const accepting = server.accept()
  const connected = Promise.withResolvers()
  t.after(onRemoteDesktop(event => {
    if (event.type === 'answer') connected.resolve()
  }))
  remoteViewer('connect', 'active', { host, port: server.port, sdp: offer, password })
  const session = await accepting
  session.send(session.response)
  await session.read()
  session.send(answer)
  await connected.promise

  const [socket] = sockets
  const messages = []
  socket.on('message', raw => messages.push(raw))
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const minute = 60000
  now += 25 * minute
  const activity = once(socket, 'message')
  remoteViewerActivity('active')
  remoteViewerActivity('active')
  await activity
  now += 6 * minute
  assert.equal(await status(), 200)
  assert.deepEqual(messages, ['activity'])
  now += 31 * minute
  assert.equal(await status(), 401)
  await session.closed
})

test('the viewer withholds the offer until the desktop confirms the TLS-bound login', { timeout: 10000 }, async t => {
  const { url, options } = await webApp(t)
  await opaque.ready
  const server = await desktop(t, [registration(password)], certificate())
  const accepting = server.accept()
  const ws = new WebSocket(url, options)
  await once(ws, 'open')
  ws.send(JSON.stringify({ action: 'connect', host, port: server.port, sdp: offer, password }))
  const session = await accepting
  const reply = once(ws, 'message')
  session.send('invalid proof')
  const [message] = await reply
  assert.deepEqual(JSON.parse(message), { type: 'closed', value: { messageKey: 'remoteAuthenticationFailed' } })
  assert.equal((await session.reader.next()).done, true)
  await session.closed
})

test('viewer sockets use the app login and accept only private IPv4 viewer requests', { timeout: 10000 }, async t => {
  const { url, origin, options } = await webApp(t)
  await assert.rejects(once(new WebSocket(url, { origin }), 'open'), /401/)
  await assert.rejects(once(new WebSocket(url, { ...options, origin: 'https://elsewhere.example' }), 'open'), /403/)
  for (const invalid of [{ action: 'listen' }, { server: 'official', room: 'invalid' }, { server: 'invalid/path', room: 'a'.repeat(32) }, { host: '203.0.113.12' }, { host: 'localhost' }, { port: 65536 }, { sdp: 'invalid' }]) {
    const ws = new WebSocket(url, options)
    await once(ws, 'open')
    const reply = once(ws, 'message')
    ws.send(JSON.stringify({ action: 'connect', host, port: 7443, sdp: offer, password, ...invalid }))
    const [message] = await reply
    assert.equal(JSON.parse(message).type, 'closed')
  }
  assert.throws(() => remoteViewer('listen', 'host'), /hosting/)
  window.isSecureContext = false
  assert.match(remoteViewerError(), /HTTPS/)
  assert.throws(() => remoteViewer('connect', 'tab'), /HTTPS/)
})

test('Internet viewer joins a local broker, authenticates the desktop and relays WebRTC signaling', { timeout: 15000 }, async t => {
  await webApp(t)
  await opaque.ready
  const server = await desktop(t, [registration(password)], certificate(), 'electerm-remote/internet/1')
  const room = 'a'.repeat(32)
  const iceServers = [{ urls: ['stun:example.org:3478'] }]
  const broker = new WebSocket.Server({ host, port: 0, path: '/v1' })
  await once(broker, 'listening')
  t.after(() => {
    for (const client of broker.clients) client.terminate()
    broker.close()
  })
  broker.on('connection', ws => {
    ws.once('message', raw => {
      assert.deepEqual(JSON.parse(raw), { type: 'join', room, notices: true })
      const socket = connect(server.port, host)
      ws.on('message', data => {
        if (Buffer.isBuffer(data)) return socket.write(data)
        assert.deepEqual(JSON.parse(data), { type: 'active' })
        ws.send(JSON.stringify({ type: 'started' }))
      })
      socket.on('data', chunk => ws.send(chunk))
      ws.on('close', () => socket.destroy())
      ws.send(JSON.stringify({ type: 'paired', seconds: 60, iceServers }))
    })
  })
  const events = new EventEmitter()
  t.after(onRemoteDesktop(({ type, value }) => events.emit(type, value)))
  const accepting = server.accept()
  remoteViewer('connect', 'internet', { server: host + ':' + broker.address().port, room, password })
  const session = await accepting
  const ready = once(events, 'offerNeeded')
  session.send(session.response)
  assert.deepEqual(await ready, [iceServers])
  remoteViewer('offer', 'internet', offer)
  assert.equal(await session.read(), offer)
  const answered = once(events, 'answer')
  session.send(answer)
  assert.deepEqual(await answered, [answer])
  const candidate = { candidate: 'test candidate', sdpMid: '0' }
  remoteViewer('candidate', 'internet', candidate)
  assert.deepEqual(await session.read(), candidate)
  const incoming = once(events, 'candidate')
  session.send(candidate)
  assert.deepEqual(await incoming, [candidate])
  const lease = once(events, 'lease')
  remoteViewer('active', 'internet')
  assert.deepEqual(await lease, [60])
  remoteViewer('stop', 'internet')
  await session.closed
})

test('custom broker requires an exact fingerprint for an untrusted certificate', async t => {
  const server = await desktop(t, [], certificate())
  const peer = await trust.inspect(host, server.port)
  assert.equal(peer.authorized, false)
  assert.equal(trust.isRemoteFingerprint(peer.fingerprint), true)
  assert.throws(() => trust.verifiedOptions(peer), /Verify/)
  assert.throws(() => trust.verifiedOptions(peer, 'a'.repeat(42) + 'A'), /fingerprint changed/)
  const options = trust.verifiedOptions(peer, peer.fingerprint)
  assert.equal(options.rejectUnauthorized, true)
  assert.equal(options.checkServerIdentity(host, peer.cert), undefined)
  assert.equal(trust.parseRemoteServer('127.1:1234'), null)
  assert.equal(trust.canPinRemoteServer('remote.electerm.org'), false)
})

test('the broker probe and WebSocket upgrade honor the web server CA list with or without a pin', async t => {
  const issuer = certificate({ ca: true })
  const server = https.createServer(certificate({ issuer }))
  const broker = new WebSocket.Server({ server })
  server.listen(0, host)
  await once(server, 'listening')
  const options = https.globalAgent.options
  const original = options.ca
  t.after(() => {
    if (original === undefined) delete options.ca
    else options.ca = original
    for (const client of broker.clients) client.terminate()
    broker.close()
    server.close()
  })
  options.ca = [issuer.cert]
  const { port } = server.address()
  const peer = await trust.inspect(host, port)
  assert.equal(peer.authorized, true)
  for (const pin of [undefined, peer.fingerprint]) {
    const ws = new WebSocket('wss://' + host + ':' + port, trust.verifiedOptions(peer, pin))
    await once(ws, 'open')
    ws.close()
    await once(ws, 'close')
  }
})

test('the mobile WebView keeps the password and embedded Node verifies the desktop proof', { timeout: 12000 }, async t => {
  const { prepareLogin } = await import('../../src/mobile/overrides/client/web-components/remote-login.ts')
  const { webViewLogin } = await import('../../src/app/lib/remote-viewer-login.js')
  const { connect } = await import('node:tls')
  await opaque.ready
  for (const dual of [false, true]) {
    const record = registration(password)
    const records = dual ? [registration('other password'), record] : [record]
    const server = await desktop(t, records, certificate())
    const accepting = server.accept()
    const client = await prepareLogin(password)
    assert.deepEqual(Object.keys(client.credentials), ['requests'])
    const login = webViewLogin(client.credentials.requests, client.finish)
    const socket = connect({
      host,
      port: server.port,
      minVersion: 'TLSv1.3',
      rejectUnauthorized: false,
      ALPNProtocols: ['electerm-remote/3', 'electerm-remote/2']
    })
    t.after(() => socket.destroy())
    await once(socket, 'secureConnect')
    const reader = createInterface({ input: socket })[Symbol.asyncIterator]()
    socket.write(JSON.stringify(login.start(dual)) + '\n')
    const response = JSON.parse((await reader.next()).value)
    const result = await login.finish(socket, response)
    assert.equal(result.request.temporary, dual)
    socket.write(JSON.stringify(result.request) + '\n')
    const session = await accepting
    assert.throws(() => result.check('invalid proof'), /Authentication failed/)
    result.check(session.response)
    socket.destroy()
    await session.closed
  }
})
