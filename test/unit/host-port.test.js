import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import formatHostPort from '../../src/app/common/format-host-port.js'
import { parseDestination } from '../../src/app/server/rdp-proxy.js'
import proxySock from '../../src/app/server/socks.js'

test('RDP destinations round-trip bare IPv6, IPv4 and host names', () => {
  for (const host of ['2001:db8::1', '192.0.2.1', 'desktop.example']) {
    assert.deepEqual(parseDestination(formatHostPort(host, 3390)), { host, port: 3390 })
  }
  assert.equal(formatHostPort('::1', 3389), '[::1]:3389')
})

test('the HTTP CONNECT request brackets an IPv6 destination', { timeout: 3000 }, async t => {
  const server = createServer()
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let destination
  server.once('connect', (req, socket) => {
    destination = req.url
    socket.end('HTTP/1.1 200 Connection Established\r\n\r\n')
  })
  const { socket } = await proxySock({
    host: '2001:db8::1',
    port: 2222,
    proxy: 'http://127.0.0.1:' + server.address().port
  })
  socket.destroy()
  assert.equal(destination, '[2001:db8::1]:2222')
})
