import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import express from 'express'
import expressWs from 'express-ws'
import WebSocket from 'ws'
import pug from 'pug'
import { createBrowserAuth } from '../../src/app/lib/browser-auth.js'
import { makeCaptcha } from '../../src/app/lib/login-captcha.js'
import { TOTP, Secret } from 'otpauth'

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
  app.post('/app/login', auth.login)
  app.post('/app/login-captcha', auth.captcha)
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

const totpSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const totpEnv = { ENABLE_TOTP: '1', TOTP_SECRET: totpSecret }
const emailEnv = { ENABLE_EMAIL_2FA: '1', SMTP_HOST: 'mail.example', SMTP_FROM: 'login@example.com', AUTH_EMAIL: 'admin@example.com' }
const testTotp = new TOTP({ secret: Secret.fromBase32(totpSecret), digits: 6, period: 30, algorithm: 'SHA1' })
const currentTotp = () => testTotp.generate()

test('TOTP matches RFC 6238 SHA-1 test vector (six digits)', () => {
  assert.equal(testTotp.generate({ timestamp: 59000 }), '287082')
  assert.throws(() => createBrowserAuth({ ...env, ...totpEnv, TOTP_SECRET: 'ABC' }), /TOTP_SECRET/)
  assert.throws(() => createBrowserAuth({ ...env, ...totpEnv, ENABLE_AUTH: '' }), /ENABLE_AUTH/)
  assert.throws(() => createBrowserAuth({ ...env, ENABLE_EMAIL_2FA: 'true' }), /SMTP_HOST/)
  assert.throws(() => createBrowserAuth({ ...env, CAPTCHA_TYPE: 'unknown' }), /CAPTCHA_TYPE/)
})

for (const type of ['image', 'slider']) {
  test(type + ' CAPTCHA provides raster images without an answer field', async () => {
    const { answer, publicData } = await makeCaptcha(type)
    assert.match(publicData.image, /^data:image\/png;base64,/)
    assert.equal(publicData.answer, undefined)
    if (type === 'slider') {
      assert.ok(answer >= 70)
      assert.match(publicData.piece, /^data:image\/png;base64,/)
    } else {
      assert.equal(answer.length, 5)
    }
  })

  test(type + ' CAPTCHA is mandatory, origin checked, single-use and server validated', async t => {
    const answer = type === 'image' ? 'ABCDE' : 123
    const f = await fixture(t, { mfaOptions: { captchaFactory: () => ({ answer, publicData: { type } }) } }, { CAPTCHA_TYPE: type })
    assert.equal((await f.post('/login-captcha', {}, { origin: 'https://wrong.example' })).status, 403)
    assert.equal((await f.post('/login', { password: '1' })).status, 401)
    const c = await f.post('/login-captcha', {})
    assert.equal(c.headers.get('cache-control'), 'no-store')
    const { id } = await c.json()
    assert.equal((await f.post('/login', { password: '1', captchaId: id, captchaAnswer: type === 'image' ? 'WRONG' : 50 })).status, 401)
    assert.equal((await f.post('/login', { password: '1', captchaId: id, captchaAnswer: answer })).status, 401)
    const fresh = await (await f.post('/login-captcha', {})).json()
    const body = { password: '1', captchaId: fresh.id, captchaAnswer: answer }
    const success = await f.post('/login', body)
    assert.equal(success.status, 200)
    assert.equal(await f.status(success.headers.get('set-cookie').split(';')[0]), 200)
    assert.equal((await f.post('/login', body)).status, 401)
  })
}

test('both factors are required and pending challenge cannot authenticate HTTP or WebSocket', async t => {
  let emailCode
  const f = await fixture(t, { mfaOptions: { sendEmail: async code => { emailCode = code } } }, { ...totpEnv, ...emailEnv })
  assert.equal((await f.post('/login', { password: 'bad' })).status, 401)
  assert.equal(emailCode, undefined)
  const start = await f.post('/login', { password: '1' })
  assert.equal(start.status, 202)
  assert.equal(start.headers.get('set-cookie'), null)
  const pending = await start.json()
  assert.equal(pending.email, true)
  assert.equal(pending.totp, true)
  const { challengeId } = pending
  assert.equal(await f.status('electerm_session=' + challengeId), 401)
  await assert.rejects(f.socket('electerm_session=' + challengeId), /401/)
  assert.equal((await f.post('/login', { challengeId, emailCode })).status, 401)
  assert.equal((await f.post('/login', { challengeId, totpCode: currentTotp() })).status, 401)
  const credentials = { challengeId, emailCode, totpCode: currentTotp() }
  const done = await f.post('/login', credentials)
  assert.equal(done.status, 200)
  const cookie = done.headers.get('set-cookie').split(';')[0]
  assert.equal(await f.status(cookie), 200)
  const ws = await f.socket(cookie)
  ws.close()
  assert.equal((await f.post('/login', credentials)).status, 401)
})

test('TOTP-only mode rejects reuse across different pending challenges', async t => {
  const f = await fixture(t, undefined, totpEnv)
  const a = await (await f.post('/login', { password: '1' })).json()
  const b = await (await f.post('/login', { password: '1' })).json()
  const code = currentTotp()
  assert.equal((await f.post('/login', { challengeId: a.challengeId, totpCode: code })).status, 200)
  assert.equal((await f.post('/login', { challengeId: b.challengeId, totpCode: code })).status, 401)
})

test('email-only mode fails closed on SMTP errors and throttles resend', async t => {
  const f = await fixture(t, { mfaOptions: { sendEmail: async () => { throw new Error('SMTP offline') } } }, emailEnv)
  const failed = await f.post('/login', { password: '1' })
  assert.equal(failed.status, 503)
  assert.equal(failed.headers.get('set-cookie'), null)
  assert.equal((await f.post('/login', { password: '1' })).status, 429)
  assert.equal(await f.status(''), 401)
})

test('email-only mode accepts the issued code exactly once', async t => {
  let emailCode
  const f = await fixture(t, { mfaOptions: { sendEmail: async code => { emailCode = code } } }, emailEnv)
  const start = await f.post('/login', { password: '1' })
  const { challengeId } = await start.json()
  assert.equal(start.status, 202)
  assert.match(emailCode, /^\d{6}$/)
  const wrong = emailCode === '000000' ? '000001' : '000000'
  assert.equal((await f.post('/login', { challengeId, emailCode: wrong })).status, 401)
  assert.equal((await f.post('/login', { challengeId, emailCode })).status, 200)
  assert.equal((await f.post('/login', { challengeId, emailCode })).status, 401)
})

test('CAPTCHA and TOTP must both pass, even across different origins', async t => {
  const f = await fixture(t, { mfaOptions: { captchaFactory: () => ({ answer: 'ABCDE', publicData: { type: 'image' } }) } }, { ...totpEnv, CAPTCHA_TYPE: 'image' })
  assert.equal((await f.post('/login', { password: '1', totpCode: currentTotp() })).status, 401)
  const captcha = await (await f.post('/login-captcha', {})).json()
  const start = await f.post('/login', { password: '1', captchaId: captcha.id, captchaAnswer: 'abcde' })
  assert.equal(start.status, 202)
  assert.equal(start.headers.get('set-cookie'), null)
  const { challengeId } = await start.json()
  assert.equal((await f.post('/login', { challengeId, totpCode: currentTotp() }, { origin: 'https://other.example' })).status, 403)
  assert.equal((await f.post('/login', { challengeId, totpCode: currentTotp() })).status, 200)
})

test('expired CAPTCHA and second-factor challenges are rejected', async t => {
  const f = await fixture(t, { mfaOptions: { captchaFactory: () => ({ answer: 'ABCDE', publicData: { type: 'image' } }) } }, { ...totpEnv, CAPTCHA_TYPE: 'image' })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const expired = await (await f.post('/login-captcha', {})).json()
  now += 120001
  assert.equal((await f.post('/login', { password: '1', captchaId: expired.id, captchaAnswer: 'ABCDE' })).status, 401)
  const fresh = await (await f.post('/login-captcha', {})).json()
  const start = await f.post('/login', { password: '1', captchaId: fresh.id, captchaAnswer: 'ABCDE' })
  assert.equal(start.status, 202)
  const { challengeId } = await start.json()
  now += 300001
  assert.equal((await f.post('/login', { challengeId, totpCode: currentTotp() })).status, 401)
  assert.equal(await f.status('electerm_session=' + challengeId), 401)
})

for (const type of ['image', 'slider']) {
  test(type + ' CAPTCHA integration uses actual open-source renderer and rejects replay', async t => {
    let answer
    const f = await fixture(t, {
      mfaOptions: {
        captchaFactory: async kind => {
          const challenge = await makeCaptcha(kind)
          answer = challenge.answer
          return challenge
        }
      }
    }, { CAPTCHA_TYPE: type })
    const response = await f.post('/login-captcha', {})
    assert.equal(response.status, 200)
    const challenge = await response.json()
    const png = Buffer.from(challenge.image.split(',')[1], 'base64')
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16), type === 'image' ? 200 : 280)
    assert.equal(png.readUInt32BE(20), type === 'image' ? 64 : 128)
    assert.equal(challenge.answer, undefined)
    if (type === 'slider') {
      const piece = Buffer.from(challenge.piece.split(',')[1], 'base64')
      assert.equal(piece.readUInt32BE(16), 44)
      assert.equal(piece.readUInt32BE(20), 44)
    }
    const body = { password: '1', captchaId: challenge.id, captchaAnswer: answer }
    assert.equal((await f.post('/login', body)).status, 200)
    assert.equal((await f.post('/login', body)).status, 401)
  })
}

test('CAPTCHA renderer failure is fail-closed', async t => {
  const f = await fixture(t, { mfaOptions: { captchaFactory: async () => { throw new Error('renderer unavailable') } } }, { CAPTCHA_TYPE: 'image' })
  assert.equal((await f.post('/login-captcha', {})).status, 503)
  assert.equal((await f.post('/login', { password: '1' })).status, 401)
  assert.equal(await f.status(''), 401)
})
