import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import express from 'express'
import expressWs from 'express-ws'
import WebSocket from 'ws'
import pug from 'pug'
import { getLoginExtension } from '../../src/app/lib/extensions.js'
import { createBrowserAuth } from '../../src/app/lib/browser-auth.js'

const env = { ENABLE_AUTH: '1', HOST: '127.0.0.1', PORT: '5577', SERVER_PASS: '1', PUBLIC_ORIGIN: 'https://terminal.example' }

async function fixture (t, options, overrides) {
  const app = express()
  const server = createServer(app).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const auth = createBrowserAuth({ ...env, PORT: port, ...overrides }, '/app', options)
  const { getWss } = expressWs(app, server, { wsOptions: { verifyClient: auth.verifyClient } })
  getWss().prependListener('connection', auth.trackSocket)
  app.use(express.json())
  if (auth.challenge) app.post('/app/login/challenge', auth.challenge)
  app.post('/app/login', auth.login)
  app.post('/app/logout', auth.logout)
  app.get('/app/private', auth.requireSession, (req, res) => res.json(req.auth))
  app.ws('/app/socket', ws => ws.on('message', data => ws.send(data)))
  t.after(() => {
    for (const ws of getWss().clients) ws.terminate()
    server.close()
  })
  const origin = 'http://127.0.0.1:' + port
  const url = origin + '/app'
  function post (path, body, headers = {}) {
    return fetch(url + path, {
      method: 'POST',
      headers: { origin: env.PUBLIC_ORIGIN, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    })
  }
  async function login () {
    const res = await post('/login', { password: env.SERVER_PASS })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
    const header = res.headers.get('set-cookie')
    for (const attr of ['Path=/app', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(header.includes(attr))
    return header.split(';')[0]
  }
  async function socket (cookie, origin = env.PUBLIC_ORIGIN) {
    const ws = new WebSocket(url.replace('http:', 'ws:') + '/socket', { origin, headers: { cookie } })
    await once(ws, 'open')
    return ws
  }
  async function status (cookie) {
    return (await fetch(url + '/private', { headers: { cookie } })).status
  }
  return { post, login, socket, status, origin }
}

test('enabled authentication requires a password and validates the configured origin', () => {
  for (const password of [undefined, '', ' ']) {
    assert.throws(() => createBrowserAuth({ ...env, SERVER_PASS: password }), /SERVER_PASS/)
  }
  assert.throws(() => createBrowserAuth({ ...env, PUBLIC_ORIGIN: 'http://terminal.example' }))
})

test('legacy configurations keep their password and ignore retired JWT settings', async t => {
  for (const flag of ['1', 'true', 'false', '0']) {
    const legacy = {
      ENABLE_AUTH: flag,
      SERVER_PASS: 'some-login-pass-word',
      SERVER_SECRET: 'retired fixture key',
      TOKEN_EXPIRED_TIME: '120y',
      PUBLIC_ORIGIN: ''
    }
    const f = await fixture(t, undefined, legacy)
    const headers = { origin: f.origin }
    assert.equal((await f.post('/login', {}, headers)).status, 401)
    const res = await f.post('/login', { password: legacy.SERVER_PASS }, headers)
    assert.equal(res.status, 200)
    assert.equal(await f.status(res.headers.get('set-cookie').split(';')[0]), 200)
  }
})

test('remote login without a pinned origin checks host and port and sets Secure for HTTPS', async t => {
  const f = await fixture(t, undefined, { HOST: '0.0.0.0', PUBLIC_ORIGIN: '' })
  const body = { password: env.SERVER_PASS }
  for (const origin of [f.origin, f.origin.replace('http:', 'https:')]) {
    const res = await f.post('/login', body, { origin })
    assert.equal(res.status, 200)
    const header = res.headers.get('set-cookie')
    assert.equal(header.includes('Secure'), origin.startsWith('https:'))
    const cookie = header.split(';')[0]
    const ws = await f.socket(cookie, origin)
    ws.close()
    const otherScheme = origin === f.origin ? origin.replace('http:', 'https:') : f.origin
    await assert.rejects(f.socket(cookie, otherScheme), /403/)
    await assert.rejects(f.socket(cookie, 'https://other.example'), /403/)
    assert.equal((await f.post('/logout', {}, { cookie, origin })).status, 204)
  }
  for (const origin of ['null', 'https://other.example', f.origin + '0']) {
    assert.equal((await f.post('/login', body, { origin })).status, 403)
  }
})

test('unset or empty ENABLE_AUTH opens HTTP and WebSockets without login', async t => {
  for (const flag of [undefined, '']) {
    const f = await fixture(t, undefined, { ENABLE_AUTH: flag, HOST: '0.0.0.0', SERVER_PASS: '', PUBLIC_ORIGIN: '' })
    assert.equal(await f.status(''), 200)
    const ws = await f.socket('', f.origin)
    const echo = once(ws, 'message')
    ws.send('open')
    assert.equal((await echo)[0].toString(), 'open')
    ws.close()
    await assert.rejects(f.socket('', 'https://other.example'), /403/)
  }
})

test('logout revokes only its session across HTTP, upgrades and open sockets', async t => {
  const f = await fixture(t)
  const cookie = await f.login()
  const other = await f.login()
  assert.equal(await f.status(cookie), 200)
  await assert.rejects(f.socket(cookie, 'https://other.example'), /403/)
  const ws = await f.socket(cookie)
  const closed = once(ws, 'close')
  assert.equal((await f.post('/logout', {}, { cookie, origin: 'null' })).status, 403)
  assert.equal((await f.post('/logout', {}, { cookie })).status, 204)
  await closed
  assert.equal(await f.status(cookie), 401)
  await assert.rejects(f.socket(cookie), /401/)
  assert.equal(await f.status(other), 200)
})

for (const timeout of ['idleMs', 'lifetimeMs']) {
  test(timeout + ' expires existing sockets and rejects subsequent requests', { timeout: 5000 }, async t => {
    const f = await fixture(t, { [timeout]: 250 })
    const cookie = await f.login()
    const ws = await f.socket(cookie)
    const closed = once(ws, 'close')
    if (timeout === 'lifetimeMs') {
      const interval = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('active') }, 25)
      t.after(() => clearInterval(interval))
    }
    await closed
    assert.equal(await f.status(cookie), 401)
    await assert.rejects(f.socket(cookie), /401/)
  })
}

test('failed password attempts are throttled and omitted passwords are rejected', async t => {
  const f = await fixture(t)
  for (let i = 0; i < 5; i++) assert.equal((await f.post('/login', {})).status, 401)
  const res = await f.post('/login', { password: env.SERVER_PASS })
  assert.equal(res.status, 429)
  assert.ok(Number(res.headers.get('retry-after')) > 0)
})

test('page bootstrap preserves text without emitting literal HTML delimiters', () => {
  const html = pug.renderFile('src/app/views/index.pug', { _global: { label: '<label>' } })
  const line = html.match(/window\.et = (\{[^\n]*?\})/)[1]
  assert.equal(JSON.parse(line).label, '<label>')
  assert.ok(!line.includes('<'))
})

test('login extension configuration requires one verifier and enabled password authentication', () => {
  assert.equal(getLoginExtension([{ appExtend () {} }]), undefined)
  assert.throws(() => getLoginExtension([{ login: {} }, { login: {} }]), /only one/)
  assert.throws(() => getLoginExtension([{ login: null }]), /Missing/)
  assert.throws(() => createBrowserAuth(env, '', { loginExtension: {} }), /Invalid/)
  assert.throws(() => createBrowserAuth({ ...env, ENABLE_AUTH: '' }, '', {
    loginExtension: { verify: () => true }
  }), /ENABLE_AUTH/)
})

test('only an explicit extension approval after the password can issue a session', async t => {
  let checks = 0
  const loginExtension = {
    challenge: (req, res) => res.json({ prompt: 'test' }),
    beforePassword: req => req.body.ready === true,
    async verify (req, res) {
      checks++
      if (req.body.step === 'begin') return res.status(202).json({ next: 'confirm' })
      return req.body.approved
    }
  }
  const f = await fixture(t, { loginExtension })
  assert.equal((await f.post('/login/challenge', {}, { origin: 'https://other.example' })).status, 403)
  const challenge = await f.post('/login/challenge', {})
  assert.equal(challenge.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await challenge.json(), { prompt: 'test' })
  const submit = data => f.post('/login', { password: env.SERVER_PASS, ready: true, ...data })
  for (const data of [{ password: 'bad' }, { ready: false }]) {
    assert.equal((await submit({ approved: true, ...data })).status, 401)
  }
  assert.equal(checks, 0)
  const pending = await submit({ step: 'begin' })
  assert.equal(pending.status, 202)
  assert.equal(pending.headers.get('set-cookie'), null)
  assert.equal(await f.status(''), 401)
  await assert.rejects(f.socket(''), /401/)
  assert.equal((await submit({})).status, 401)
  assert.equal((await submit({ approved: 'true' })).status, 401)
  const complete = await submit({ approved: true })
  assert.equal(complete.status, 200)
  assert.equal(await f.status(complete.headers.get('set-cookie').split(';')[0]), 200)
})

test('async verification reserves the address and starts the cooldown when it finishes', async t => {
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  t.after(() => release.resolve(false))
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = await fixture(t, {
    loginExtension: {
      async verify () {
        entered.resolve()
        return release.promise
      }
    }
  })
  for (let i = 0; i < 4; i++) assert.equal((await f.post('/login', {})).status, 401)
  const fifth = f.post('/login', { password: env.SERVER_PASS })
  await entered.promise
  assert.equal((await f.post('/login', {})).status, 429)
  now += 2000
  release.resolve(false)
  assert.equal((await fifth).status, 401)
  const cooldown = await f.post('/login', {})
  assert.equal(cooldown.status, 429)
  assert.equal(cooldown.headers.get('retry-after'), '1')
  now += 1000
  assert.equal((await f.post('/login', {})).status, 401)
})

test('a timeout releases the peer and a late hook cannot finish login', async t => {
  const late = Promise.withResolvers()
  let firstSignal
  let checks = 0
  const f = await fixture(t, {
    verificationTimeoutMs: 60,
    loginExtension: {
      beforePassword (req, signal) {
        if (!firstSignal) {
          firstSignal = signal
          return late.promise
        }
        return true
      },
      verify () {
        checks++
        return true
      }
    }
  })
  const credentials = { password: env.SERVER_PASS }
  const timeout = await f.post('/login', credentials)
  assert.equal(timeout.status, 503)
  assert.equal(timeout.headers.get('set-cookie'), null)
  assert.equal(firstSignal.aborted, true)
  late.resolve(true)
  assert.equal((await f.post('/login', credentials)).status, 200)
  assert.equal(checks, 1)
})

test('a disconnected login cancels verification and releases its peer address', async t => {
  const entered = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  const late = Promise.withResolvers()
  const f = await fixture(t, {
    loginExtension: {
      verify (req, res, signal) {
        if (req.body.wait) {
          signal.addEventListener('abort', stopped.resolve, { once: true })
          entered.resolve()
          return late.promise
        }
        return true
      }
    }
  })
  const controller = new AbortController()
  const request = fetch(f.origin + '/app/login', {
    method: 'POST',
    signal: controller.signal,
    headers: { origin: env.PUBLIC_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ password: env.SERVER_PASS, wait: true })
  })
  await entered.promise
  controller.abort()
  await assert.rejects(request, { name: 'AbortError' })
  await stopped.promise
  assert.equal((await f.post('/login', { password: env.SERVER_PASS })).status, 200)
  late.resolve(true)
})

test('extension 401 responses and explicit false verdicts count towards cooldown', async t => {
  const f = await fixture(t, {
    loginExtension: {
      verify (req, res) {
        if (req.body.custom) {
          res.status(403).json({ reason: 'declined' })
          return false
        }
        return res.status(401).json({ reason: 'declined' })
      }
    }
  })
  for (let i = 0; i < 5; i++) {
    const custom = i % 2 === 1
    const result = await f.post('/login', { password: env.SERVER_PASS, custom })
    assert.equal(result.status, custom ? 403 : 401)
    assert.deepEqual(await result.json(), { reason: 'declined' })
    assert.equal(result.headers.get('set-cookie'), null)
  }
  assert.equal((await f.post('/login', { password: env.SERVER_PASS })).status, 429)
})
