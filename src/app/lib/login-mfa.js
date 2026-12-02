import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import nodemailer from 'nodemailer'
import { makeCaptcha } from './login-captcha.js'

const minute = 60_000
const maxEntries = 1024
const token = () => randomBytes(32).toString('hex')
function flag (value) {
  if (value === undefined || value === '' || value === '0' || value === 'false') return false
  if (value === '1' || value === 'true') return true
  throw new Error('MFA flags must be 0, 1, false or true')
}
export function decodeBase32 (value = '') {
  const clean = value.toUpperCase().replace(/=+$/, '')
  if (!/^[A-Z2-7]+$/.test(clean)) throw new Error('TOTP_SECRET must be Base32')
  let bits = 0
  let buffer = 0
  const bytes = []
  for (const c of clean) {
    buffer = (buffer << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 255)
      buffer &= (1 << bits) - 1
    }
  }
  if (buffer !== 0 || bits >= 5 || bytes.length < 20) throw new Error('TOTP_SECRET must encode at least 20 random bytes in Base32')
  return Buffer.from(bytes)
}
export function totpCode (key, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', key).update(counter).digest()
  return String((mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}
function equal (a, b) {
  return typeof b === 'string' && a.length === b.length &&
    Buffer.byteLength(b) === a.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
}
function clean (map, now) {
  for (const [id, value] of map) if (value.expires <= now) map.delete(id)
}
function bound (entry, req, now) {
  return entry && entry.expires > now && entry.ip === req.socket.remoteAddress && entry.origin === req.headers.origin
}
export function createLoginMfa (env, { captchaFactory = makeCaptcha, sendEmail } = {}) {
  const type = env.CAPTCHA_TYPE || 'none'
  if (!['none', 'image', 'slider'].includes(type)) throw new Error('Invalid CAPTCHA_TYPE')
  const email = flag(env.ENABLE_EMAIL_2FA)
  const totp = flag(env.ENABLE_TOTP)
  const active = type !== 'none' || email || totp
  if (active && !env.ENABLE_AUTH) throw new Error('MFA requires ENABLE_AUTH')
  const secret = totp ? decodeBase32(env.TOTP_SECRET) : null
  let mail = sendEmail
  if (email) {
    if (!env.SMTP_HOST || !env.AUTH_EMAIL || !env.SMTP_FROM) throw new Error('Email MFA requires SMTP_HOST, AUTH_EMAIL and SMTP_FROM')
    if (!/^[^\s,@<>]+@[^\s,@<>]+$/.test(env.AUTH_EMAIL)) throw new Error('AUTH_EMAIL must be a single email address')
    if (!!env.SMTP_USER !== !!env.SMTP_PASS) throw new Error('SMTP_USER and SMTP_PASS must be set together')
    const port = Number(env.SMTP_PORT || 587)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP_PORT')
    const secure = port === 465
    if (!mail) {
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure,
        requireTLS: !secure,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        disableFileAccess: true,
        disableUrlAccess: true
      })
      mail = code => transport.sendMail({
        from: env.SMTP_FROM,
        to: env.AUTH_EMAIL,
        subject: 'Electerm Web sign-in code',
        text: 'Your sign-in code: ' + code + '. It expires in 5 minutes.'
      })
    }
  }
  const captchas = new Map()
  const pending = new Map()
  const requests = new Map()
  let lastMail = 0
  let lastTotpStep = -1
  let verificationWindow = 0
  let verificationFailures = 0
  function challenge (req, res) {
    const now = Date.now()
    if (type === 'none') return res.json({ type })
    clean(captchas, now)
    clean(requests, now)
    const ip = req.socket.remoteAddress
    const recent = requests.get(ip)
    if (recent?.count >= 15 || (!recent && requests.size >= maxEntries) || captchas.size >= maxEntries) {
      return res.set('Retry-After', '60').sendStatus(429)
    }
    requests.set(ip, { count: (recent?.count || 0) + 1, expires: recent?.expires || now + minute })
    const id = token()
    const { answer, publicData } = captchaFactory(type)
    captchas.set(id, { answer, ip, origin: req.headers.origin, expires: now + 2 * minute })
    res.json({ ...publicData, id })
  }
  function verifyCaptcha (req, now) {
    if (type === 'none') return true
    const id = req.body?.captchaId
    const entry = captchas.get(id)
    if (!bound(entry, req, now)) return false
    captchas.delete(id)
    const value = req.body?.captchaAnswer
    return type === 'image'
      ? typeof value === 'string' && equal(entry.answer, value.trim().toUpperCase())
      : Number.isInteger(value) && Math.abs(value - entry.answer) <= 4
  }
  async function start (req, res, now) {
    clean(pending, now)
    if (pending.size >= maxEntries || (email && now - lastMail < minute)) {
      res.set('Retry-After', '60').sendStatus(429)
      return
    }
    const id = token()
    const code = email ? String(randomInt(1000000)).padStart(6, '0') : null
    const entry = { ip: req.socket.remoteAddress, origin: req.headers.origin, expires: now + 5 * minute, code, attempts: 0, ready: !email }
    pending.set(id, entry)
    if (email) {
      lastMail = now
      try {
        await mail(code)
        entry.ready = true
      } catch {
        pending.delete(id)
        res.sendStatus(503)
        return
      }
    }
    res.status(202).json({ challengeId: id, email, totp })
  }
  function verify (req, now) {
    const id = req.body?.challengeId
    const entry = pending.get(id)
    if (!bound(entry, req, now) || !entry.ready) return false
    if (now >= verificationWindow) {
      verificationWindow = now + minute
      verificationFailures = 0
    }
    // A single configured identity is shared by all addresses. Limit distributed
    // guessing as well as the per-IP and per-challenge limits.
    if (verificationFailures >= 20) return false
    verificationFailures++
    if (++entry.attempts >= 5) pending.delete(id)
    if (email && !equal(entry.code, req.body?.emailCode)) return false
    if (totp) {
      const current = Math.floor(now / 30000)
      const step = [current, current - 1, current + 1].find(step =>
        step > lastTotpStep && equal(totpCode(secret, step), req.body?.totpCode))
      if (step === undefined) return false
      lastTotpStep = step
    }
    verificationFailures--
    pending.delete(id)
    return true
  }
  return { active, type, email, totp, challenge, verifyCaptcha, start, verify }
}
