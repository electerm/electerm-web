import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { randomInt } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import FtpSrv from '@electerm/ftp-srv'
import { FtpClientWrapper as FtpClient } from '../../src/app/server/ftp-client.js'
import { Ftp } from '../../src/app/server/session-ftp.js'

// Exercise basic-ftp's real mode selection and response parsing, recording
// socket destinations without making connections to the advertised addresses.
function fixture (t, options, remoteAddress = '192.0.2.10') {
  const wrapper = new FtpClient(options)
  t.after(() => wrapper.close())
  const trace = []
  const context = {
    socket: { remoteAddress },
    log () {},
    request: async command => {
      trace.push(command)
      if (command === 'EPSV') return { code: 229, message: '229 Entering Extended Passive Mode (|||40001|)' }
      return { code: 227, message: '227 Entering Passive Mode (127,0,0,1,156,71)' }
    },
    _newSocket () {
      const socket = new EventEmitter()
      socket.setTimeout = () => {}
      socket.connect = ({ host, port }, ready) => {
        trace.push([host, port])
        if (port === 40001 && context.failEpsv) socket.emit('error', new Error('ECONNREFUSED'))
        else ready()
      }
      return socket
    }
  }
  return { trace, context, prepare: () => wrapper.client.prepareTransfer(context) }
}

test('old and default FTP bookmarks prefer EPSV and reject a different PASV host', async t => {
  for (const options of [undefined, { ignorePasvIp: false, disableEpsv: false }, { ignorePasvIp: 'false', disableEpsv: 'false' }]) {
    const { trace, context, prepare } = fixture(t, options)
    context.failEpsv = true
    await assert.rejects(prepare(), /PASV returned another host/)
    assert.deepEqual(trace, ['EPSV', ['192.0.2.10', 40001], 'PASV'])
  }
})

test('a proxy peer is not substituted for an unrelated PASV host', async t => {
  const { trace, context, prepare } = fixture(t, { proxy: 'socks5://proxy.example', ignorePasvIp: true, disableEpsv: true })
  context.failEpsv = true
  await assert.rejects(prepare(), /PASV returned another host/)
  assert.deepEqual(trace, ['EPSV', ['192.0.2.10', 40001], 'PASV'])
})

test('disabling EPSV alone preserves strict PASV host checking', async t => {
  const { trace, prepare } = fixture(t, { disableEpsv: true })
  await assert.rejects(prepare(), /PASV returned another host/)
  assert.deepEqual(trace, ['PASV'])
})

test('ignoring the PASV IP still prefers EPSV and falls back after an earlier success', async t => {
  const { trace, context, prepare } = fixture(t, { ignorePasvIp: true })
  await prepare()
  context.failEpsv = true
  await prepare()
  assert.deepEqual(trace, [
    'EPSV', ['192.0.2.10', 40001],
    'EPSV', ['192.0.2.10', 40001], 'PASV', ['192.0.2.10', 40007]
  ])
})

test('both options force PASV for IPv4-mapped peers but keep EPSV for IPv6', async t => {
  const options = { ignorePasvIp: true, disableEpsv: true }
  const mapped = fixture(t, options, '::ffff:192.0.2.10')
  await mapped.prepare()
  assert.deepEqual(mapped.trace, ['PASV', ['192.0.2.10', 40007]])
  const ipv6 = fixture(t, options, '2001:db8::1')
  await ipv6.prepare()
  assert.deepEqual(ipv6.trace, ['EPSV', ['2001:db8::1', 40001]])
})

test('FTP session uses the control peer for listings, uploads and downloads despite an unrelated PASV IP', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ftp-passive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  // ftp-srv probes and then reopens each port. Avoid racing other workers
  // probing the same default port (1024) between those two steps.
  const firstPort = randomInt(20000, 48000)
  const server = new FtpSrv({
    log: { child () { return this }, trace () {}, debug () {}, info () {}, warn () {}, error () {} },
    url: 'ftp://127.0.0.1:0',
    endOnProcessSignal: false,
    pasv_min: firstPort,
    pasv_max: firstPort + 32,
    pasv_url: '203.0.113.55',
    blacklist: ['EPSV']
  })
  server.on('login', (_, resolve) => resolve({ root }))
  await server.listen()
  t.after(() => server.close())
  const bookmark = { host: '127.0.0.1', port: server.server.address().port, user: 'test', password: 'test' }
  await assert.rejects(new Ftp(bookmark).list('/'), /PASV returned another host/)
  const session = new Ftp({ ...bookmark, ignorePasvIp: true, disableEpsv: true })
  await session.writeFile('/hello.txt', 'hello')
  assert.deepEqual((await session.list('/')).map(entry => entry.name), ['hello.txt'])
  assert.equal(await session.readFile('/hello.txt'), 'hello')

  // Through a proxy the control peer is the proxy. Both the command and
  // passive channels must CONNECT to the original bookmark hostname.
  const proxy = createServer()
  const requests = []
  proxy.on('connect', (req, browser) => {
    const [host, port] = req.url.split(':')
    assert.equal(host, 'files.example')
    assert.ok(Number(port) === bookmark.port || (Number(port) >= firstPort && Number(port) <= firstPort + 32))
    requests.push(Number(port))
    const upstream = connect(Number(port), '127.0.0.1', () => {
      browser.write('HTTP/1.1 200 OK\r\n\r\n')
      browser.pipe(upstream).pipe(browser)
    })
    upstream.on('error', () => browser.destroy())
    browser.on('error', () => upstream.destroy())
    browser.on('close', () => upstream.destroy())
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  t.after(() => proxy.close())
  const proxied = new Ftp({ ...bookmark, host: 'files.example', proxy: 'http://127.0.0.1:' + proxy.address().port })
  await proxied.writeFile('/proxied.txt', '你好')
  assert.equal(await proxied.readFile('/proxied.txt'), '你好')
  assert.ok(requests.includes(bookmark.port))
  assert.ok(requests.filter(port => port !== bookmark.port).length >= 2)
})

test('FTP rejects lossy destination names before creating folders or writing data', async t => {
  const client = new FtpClient()
  t.after(() => client.close())
  const writes = []
  client.client.ensureDir = path => writes.push(path)
  client.client.uploadFrom = (_, path) => writes.push(path)
  client.setEncoding('latin1')
  await assert.rejects(client.ensureDir('/資料'), /Cannot represent FTP destination/)
  await assert.rejects(client.uploadFrom(null, '/😀.txt'), /Cannot represent FTP destination/)
  await client.ensureDir('/café')
  assert.deepEqual(writes, ['/café'])
})
