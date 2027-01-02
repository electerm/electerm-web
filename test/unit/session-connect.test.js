import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildProxyString } from '../../src/app/lib/build-proxy.js'
import { commonExtends } from '../../src/app/server/session-common.js'
import connectProxy from '../../src/app/server/socks.js'
import { checkKnownHosts } from '../../src/app/server/ssh-known-hosts.js'
import ssh2 from '../../src/app/server/ssh2.js'

test('HTTP CONNECT uses decoded credentials, IPv6 authority and preserves a coalesced greeting', { timeout: 5000 }, async t => {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const proxy = buildProxyString({
    proxyType: 0,
    proxyIp: '127.0.0.1',
    proxyPort: server.address().port,
    proxyUsername: 'test@example.org',
    proxyPassword: '/%?# :'
  })
  const options = { proxy, host: '::1', port: 22, readyTimeout: 2000 }
  server.once('connect', (req, socket) => {
    const credentials = Buffer.from('test@example.org:/%?# :').toString('base64')
    assert.equal(req.headers['proxy-authorization'], 'Basic ' + credentials)
    assert.equal(req.url, '[::1]:22')
    assert.equal(req.headers.host, req.url)
    socket.end('HTTP/1.1 200 OK\r\n\r\ngreeting')
  })
  const { socket } = await connectProxy(options)
  t.after(() => socket.destroy())
  const [chunk] = await once(socket, 'data')
  assert.equal(chunk.toString(), 'greeting')
  server.once('connect', (req, socket) => socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'))
  await assert.rejects(connectProxy(options), /HTTP 407/)
})

test('SSH host trust uses the requested port first and gives revocation precedence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'electerm-hosts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const knownHostsPath = join(dir, 'known_hosts')
  const key = ssh2.utils.generateKeyPairSync('ed25519').public
  const other = ssh2.utils.generateKeyPairSync('ed25519').public
  const hostKey = ssh2.utils.parseKey(key).getPublicSSH()
  const check = async (...entries) => {
    await writeFile(knownHostsPath, entries.join('\n'))
    const result = await checkKnownHosts({ host: 'files.test', port: 2200, hostKey, knownHostsPath })
    return result.status
  }
  assert.equal(await check('files.test ' + key), 'match')
  assert.equal(await check('files.test ' + key, '[files.test]:2200 ' + other), 'mismatch')
  assert.equal(await check('files.test,![files.test]:2200 ' + key), 'not-found')
  assert.equal(await check('[files.test]:2200 ' + key, '@revoked files.test ' + key), 'revoked')
})

test('clearing LANG keeps the remote locale and SSH output decodes across packet boundaries', async () => {
  const Session = commonExtends(class {})
  const session = new Session()
  assert.deepEqual(session.getEnv({}), { LANG: 'en_US.UTF-8' })
  session.initOptions = { envLang: '', setEnv: 'KEY=a=b' }
  assert.deepEqual(session.getEnv(), { KEY: 'a=b' })
  const stream = new EventEmitter()
  const output = session.runCmd('fixture', { exec: (cmd, opts, done) => done(null, stream) })
  const bytes = Buffer.from('你好')
  stream.emit('data', bytes.subarray(0, 1))
  stream.emit('data', bytes.subarray(1))
  stream.emit('close')
  assert.equal(await output, '你好')
})
