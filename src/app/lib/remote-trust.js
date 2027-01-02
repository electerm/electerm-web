// Only explicit confirmations are remembered. A pin supplied in an
// invitation applies to that connection alone.
import tls from 'node:tls'
import { createHash, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { isIP } from 'node:net'
import { dbAction } from './db.js'
import { getAgentCAOptions } from './system-ca.js'

function parseRemoteServer (address) {
  if (typeof address !== 'string' || address === 'official') return null
  const match = /^([a-z\d.-]{1,253})(?::(\d{1,5}))?$/i.exec(address)
  if (!match) return null
  const [, host, raw = '443'] = match
  const port = Number(raw)
  if (!port || port > 65535 || host.split('.').some(s => !s || s.length > 63 || /^-|-$/.test(s))) return null
  // WebSocket URLs interpret shortened or zero-padded IPv4 addresses
  // differently from the address shown in the invitation.
  try {
    const hostname = new URL('wss://' + host).hostname
    return hostname === host.toLowerCase() ? { host: hostname, port } : null
  } catch {
    return null
  }
}

// The official service always uses normal PKI. The local test broker uses ws.
function canPinRemoteServer (host) {
  return host !== 'remote.electerm.org' && host !== '127.0.0.1'
}

// Unpadded base64url SHA-256 digest, including canonical trailing bits.
function isRemoteFingerprint (value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)
}

const key = { _id: 'remoteServerKeys' }
let writes = Promise.resolve()

function validIdentity (server, fingerprint) {
  const address = parseRemoteServer(server)
  return address && canPinRemoteServer(address.host) &&
    address.host + ':' + address.port === server && isRemoteFingerprint(fingerprint)
}

async function list () {
  const entries = (await dbAction('data', 'findOne', key))?.entries ?? []
  if (!Array.isArray(entries) || entries.some(entry => !validIdentity(entry?.server, entry?.fingerprint)) ||
    new Set(entries.map(entry => entry.server)).size !== entries.length) {
    throw new Error('Cannot read the trusted Electerm Remote servers.')
  }
  return entries
}

async function lookup (server) {
  return (await list()).find(item => item.server === server)?.fingerprint
}

function change (server, fingerprint, forget = false) {
  // Serialize read-modify-write across windows. A stale confirmation must
  // never replace or remove a different identity.
  const write = writes.then(async () => {
    const entries = await list()
    const current = entries.find(item => item.server === server)
    if (!validIdentity(server, fingerprint) || (current && current.fingerprint !== fingerprint)) {
      throw new Error('The trusted server changed. Review its fingerprint again.')
    }
    if (forget ? !current : current) return
    const next = forget ? entries.filter(item => item !== current) : [...entries, { server, fingerprint }]
    await dbAction('data', 'update', key, { ...key, entries: next }, { upsert: true })
  })
  writes = write.catch(() => {})
  return write
}

function fingerprint (cert) {
  const spki = cert.publicKey.export({ format: 'der', type: 'spki' })
  return createHash('sha256').update(spki).digest('base64url')
}

// BoringSSL in Electron can report a self-signed CA:FALSE leaf as
// UNABLE_TO_VERIFY_LEAF_SIGNATURE. Always verify the self-signature too.
function untrustedLeaf (code) {
  return code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
}

// Probe the certificate without sending an HTTP upgrade, room or static key.
// The real WebSocket always uses certificate validation, including a fresh
// check of the pin on its own TLS connection.
async function inspect (host, port, signal) {
  const socket = tls.connect({
    ...getAgentCAOptions(),
    host,
    port,
    signal,
    servername: isIP(host) ? undefined : host,
    rejectUnauthorized: false
  })
  try {
    await once(socket, 'secureConnect')
    const cert = socket.getPeerX509Certificate()
    if (!socket.authorized) {
      if (!untrustedLeaf(socket.authorizationError) ||
        cert.subject !== cert.issuer || !cert.verify(cert.publicKey) ||
        Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) < Date.now()) {
        throw new Error('Remote server certificate verification failed: ' + socket.authorizationError)
      }
    }
    return { cert, authorized: socket.authorized, fingerprint: fingerprint(cert) }
  } finally {
    socket.destroy()
  }
}

function verifiedOptions (peer, expected) {
  if (!expected) {
    if (!peer.authorized) throw new Error('Verify the remote server fingerprint first.')
    return getAgentCAOptions()
  }
  if (peer.fingerprint !== expected) {
    throw new Error('Server fingerprint changed. Connection blocked. Verify the new key with the server operator. Expected SHA256:' +
      expected + ', received SHA256:' + peer.fingerprint)
  }
  return {
    agent: false,
    rejectUnauthorized: true,
    // Only this socket can anchor its chain at the verified non-CA leaf.
    ...(peer.authorized ? getAgentCAOptions() : { ca: peer.cert.toString(), allowPartialTrustChain: true }),
    checkServerIdentity (host, cert) {
      if (fingerprint(new X509Certificate(cert.raw)) !== expected) return new Error('Remote server fingerprint changed.')
      if (peer.authorized) return tls.checkServerIdentity(host, cert)
    }
  }
}

export { parseRemoteServer, canPinRemoteServer, isRemoteFingerprint, list, lookup, change, inspect, verifiedOptions, untrustedLeaf }
