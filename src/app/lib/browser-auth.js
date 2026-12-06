import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { isIPv4 } from 'node:net'

const minute = 60_000
const cookieName = 'electerm_session'
const interrupted = Symbol('verification interrupted')

function loopback (host) {
  return host === 'localhost' || host === '::1' || host === '[::1]' ||
    (isIPv4(host) && host.startsWith('127.'))
}

function digest (value) {
  return createHash('sha256').update(value).digest()
}

export function createBrowserAuth (env, basePath, {
  idleMs = 30 * minute,
  lifetimeMs = 12 * 60 * minute,
  verificationTimeoutMs = 2 * minute,
  loginExtension
} = {}) {
  const host = env.HOST
  const enabled = !!env.ENABLE_AUTH
  if (enabled && !env.SERVER_PASS?.trim()) {
    throw new Error('Set a unique SERVER_PASS before starting electerm-web')
  }
  if (env.PUBLIC_ORIGIN) {
    const url = new URL(env.PUBLIC_ORIGIN)
    if (url.protocol !== 'https:' || url.origin !== env.PUBLIC_ORIGIN) {
      throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash')
    }
  }

  if (enabled && !env.PUBLIC_ORIGIN && !loopback(host)) {
    console.warn('PUBLIC_ORIGIN is unset. Checking browser origins against the request Host.')
  }

  if (loginExtension) {
    if (!enabled) throw new Error('Login extensions require ENABLE_AUTH')
    if (typeof loginExtension.verify !== 'function' ||
        (loginExtension.beforePassword !== undefined && typeof loginExtension.beforePassword !== 'function') ||
        (loginExtension.challenge !== undefined && typeof loginExtension.challenge !== 'function') ||
        (loginExtension.clientFile !== undefined && !isAbsolute(loginExtension.clientFile))) {
      throw new Error('Invalid login extension')
    }
  }

  const password = enabled ? digest(env.SERVER_PASS) : null
  function cookieOptions (req) {
    return { httpOnly: true, sameSite: 'strict', secure: req.headers.origin.startsWith('https://'), path: basePath || '/' }
  }
  const sessions = new Map()
  const failures = new Map()

  function revoke (id) {
    const session = sessions.get(id)
    if (!session) return
    sessions.delete(id)
    clearTimeout(session.timer)
    for (const ws of session.sockets) {
      ws.removeAllListeners('message')
      ws.close(4001, 'Session ended')
    }
  }

  function deadline (session) {
    return Math.min(session.expires, session.lastUsed + idleMs)
  }

  function scheduleExpiry (id, session) {
    const delay = deadline(session) - Date.now()
    if (delay <= 0) return revoke(id)
    session.timer = setTimeout(() => scheduleExpiry(id, session), delay).unref()
  }

  function sessionId (req) {
    const pair = (req.headers.cookie || '').split(';').map(s => s.trim())
      .find(s => s.startsWith(cookieName + '='))
    return pair?.slice(cookieName.length + 1)
  }

  function lookup (req) {
    const id = sessionId(req)
    const session = sessions.get(id)
    if (!session) return
    if (Date.now() >= deadline(session)) return revoke(id)
    session.lastUsed = Date.now()
    return session
  }

  function validOrigin (req) {
    const origin = req.headers.origin
    if (env.PUBLIC_ORIGIN) return env.PUBLIC_ORIGIN === origin
    if (!URL.canParse(origin) || !req.headers.host) return false
    const url = new URL(origin)
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) return false
    if (req.socket.encrypted && url.protocol !== 'https:') return false
    const authority = req.headers.host.toLowerCase()
    const defaultPort = url.protocol === 'https:' ? '443' : '80'
    if (url.host === authority || (!url.port && authority === url.host + ':' + defaultPort)) return true
    // The Vite page opens sockets directly on the backend port.
    return env.NODE_ENV === 'development' &&
      url.port === String(env.DEV_PORT || 5570) &&
      authority === url.hostname + ':' + env.PORT
  }

  function challenge (req, res) {
    res.set('Cache-Control', 'no-store')
    if (!validOrigin(req)) return res.sendStatus(403)
    return loginExtension.challenge(req, res)
  }

  function matchesPassword (req) {
    const supplied = req.body?.password
    return typeof supplied === 'string' && timingSafeEqual(password, digest(supplied))
  }

  async function verifyExtension (req, res) {
    const controller = new AbortController()
    const { promise: stopped, resolve } = Promise.withResolvers()
    function stop () {
      resolve(interrupted)
      controller.abort()
    }
    function onClose () {
      if (!res.writableFinished) stop()
    }
    const timer = setTimeout(stop, verificationTimeoutMs).unref()
    res.once('close', onClose)
    try {
      if (res.destroyed) return interrupted
      if (loginExtension.beforePassword) {
        const ready = await Promise.race([stopped, loginExtension.beforePassword(req, controller.signal)])
        if (ready === interrupted) return interrupted
        if (ready !== true) return false
      }
      if (!matchesPassword(req)) return false
      return await Promise.race([stopped, loginExtension.verify(req, res, controller.signal)])
    } finally {
      clearTimeout(timer)
      res.off('close', onClose)
    }
  }

  async function login (req, res) {
    res.set('Cache-Control', 'no-store')
    if (!validOrigin(req)) return res.sendStatus(403)
    if (!enabled) return res.json({ ok: true })
    // Bound memory even when requests come from many distinct addresses.
    // Behind a proxy the bucket covers that proxy; forwarded IPs are untrusted.
    const now = Date.now()
    const ip = req.socket.remoteAddress
    for (const [key, attempt] of failures) {
      if (!attempt.pending && attempt.until <= now) failures.delete(key)
    }
    const attempt = failures.get(ip)
    if (attempt?.pending) return res.set('Retry-After', '1').sendStatus(429)
    if (attempt?.retry > now || (!attempt && failures.size >= 4096)) {
      const seconds = Math.ceil(((attempt?.retry || now + minute) - now) / 1000)
      return res.set('Retry-After', String(seconds)).sendStatus(429)
    }

    // Reserve the address before awaiting hooks. The same bounded map holds
    // in-flight checks and cooldowns, including while an extension sends mail.
    const entry = attempt || { count: 0, until: 0 }
    entry.pending = true
    failures.set(ip, entry)
    try {
      const verdict = loginExtension ? await verifyExtension(req, res) : matchesPassword(req)
      if (verdict === interrupted && !res.headersSent && !res.destroyed) return res.sendStatus(503)
      if (res.headersSent && res.statusCode !== 401 && verdict !== false) return
      if (verdict !== true || res.headersSent || res.destroyed) {
        const failed = Date.now()
        entry.count = (entry.until > failed ? entry.count : 0) + 1
        const delay = entry.count < 5 ? 0 : Math.min(60, 2 ** Math.min(6, entry.count - 5)) * 1000
        entry.retry = failed + delay
        entry.until = failed + 15 * minute
        console.warn('Login failed from', ip)
        if (!res.headersSent && !res.destroyed) res.sendStatus(401)
        return
      }
      entry.count = 0
    } finally {
      entry.pending = false
      if (!entry.count || entry.until <= Date.now()) failures.delete(ip)
    }

    revoke(sessionId(req))
    const id = randomBytes(32).toString('hex')
    const issued = Date.now()
    const session = { origin: req.headers.origin, expires: issued + lifetimeMs, lastUsed: issued, sockets: new Set() }
    sessions.set(id, session)
    scheduleExpiry(id, session)
    res.cookie(cookieName, id, cookieOptions(req)).json({ ok: true })
  }

  function matchesSessionOrigin (req) {
    const session = sessions.get(sessionId(req))
    return !session || session.origin === req.headers.origin
  }

  function logout (req, res) {
    if (!validOrigin(req) || !matchesSessionOrigin(req)) return res.sendStatus(403)
    revoke(sessionId(req))
    res.clearCookie(cookieName, cookieOptions(req)).set('Cache-Control', 'no-store').sendStatus(204)
  }

  function requireSession (req, res, next) {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (!validOrigin(req) || !matchesSessionOrigin(req))) return res.sendStatus(403)
    if (enabled && !lookup(req)) {
      if (loginExtension?.clientFile) res.set('X-Electerm-Login-Form', '1')
      return res.set('Cache-Control', 'no-store').sendStatus(401)
    }
    req.auth = { id: env.SERVER_USER || 'default_user' }
    res.set('Cache-Control', 'no-store')
    next()
  }

  function verifyClient ({ req }, done) {
    if (!validOrigin(req) || !matchesSessionOrigin(req)) return done(false, 403)
    done(!enabled || !!lookup(req), 401)
  }

  function trackSocket (ws, req) {
    if (!enabled) return
    const session = lookup(req)
    if (!session) return ws.terminate()
    session.sockets.add(ws)
    ws.on('close', () => session.sockets.delete(ws))
    ws.on('message', () => { session.lastUsed = Date.now() })
  }

  return {
    challenge: loginExtension?.challenge && challenge,
    clientFile: loginExtension?.clientFile,
    login,
    logout,
    requireSession,
    verifyClient,
    trackSocket
  }
}
