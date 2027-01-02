import { test } from 'node:test'
import { getEventListeners } from 'node:events'
import assert from 'node:assert/strict'

test('only a revoked session skips exit confirmation and coalesces socket and HTTP reloads', async t => {
  const beforeExit = () => false
  const attempts = []
  globalThis.window = {
    et: {},
    onbeforeunload: beforeExit,
    location: { reload () { attempts.push(window.onbeforeunload) } }
  }
  t.after(() => { delete globalThis.window })
  const { api } = await import('../../src/client/web-components/web-api.ts')
  // The user can decline an ordinary restart and request it again.
  await api.runGlobalAsync('restart')
  await api.runGlobalAsync('restart')
  assert.deepEqual(attempts, [beforeExit, beforeExit])
  api.sessionEnded()
  api.sessionEnded()
  assert.deepEqual(attempts, [beforeExit, beforeExit, null])
})

test('reconnecting the common socket restores only current browser listeners', async t => {
  globalThis.window = { et: {} }
  t.after(() => { delete globalThis.window })
  await import('../../src/client/web-components/web-api.ts?reconnect')
  const callbacks = new Set()
  const socket = {
    addEventListener (type, cb) { callbacks.add(cb) },
    removeEventListener (type, cb) { callbacks.delete(cb) }
  }
  window.et.commonWs = socket
  const active = () => {}
  const removed = () => {}
  socket.addEventListener('message', active)
  socket.addEventListener('message', removed)
  socket.removeEventListener('message', removed)
  callbacks.clear()
  socket.addEventListener()
  assert.equal(callbacks.size, 2) // IPC bridge and the active listener
  assert.ok(callbacks.has(active))
  assert.ok(!callbacks.has(removed))
})

test('the worker routes concurrent and immediate file replies without retaining SFTP data', async t => {
  const worker = new EventTarget()
  const output = []
  const ready = Promise.withResolvers()
  worker.postMessage = data => {
    if (data.action === 'worker-init') ready.resolve()
    else output.push(data)
  }
  const OriginalSocket = globalThis.WebSocket
  let socket
  globalThis.self = worker
  globalThis.WebSocket = class extends EventTarget {
    constructor () {
      super()
      socket = this
      queueMicrotask(() => this.onopen())
    }

    send (json) {
      const { uid } = JSON.parse(json)
      this.reply(uid)
    }

    reply (id) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id, data: id }) }))
    }
  }
  t.after(() => {
    globalThis.WebSocket = OriginalSocket
    delete globalThis.self
  })
  const send = data => worker.dispatchEvent(new MessageEvent('message', { data: { wsId: 'files', ...data } }))
  await import('../../src/client/entry-web/worker.ts')
  await ready.promise
  send({ action: 'create', id: 'files', args: ['sftp', 'files', 'session', { host: 'localhost', port: 80 }] })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(output.at(-1).action, 'create')
  output.length = 0

  // services/sftp/client sends the request and then subscribes to its reply.
  send({ action: 's', args: [{ action: 'sftp-func', uid: 'list:0' }] })
  send({ action: 'once', id: 'list:0' })
  assert.deepEqual(output.map(item => item.data.data), ['list:0'])
  for (let i = 1; i <= 100; i++) send({ action: 'once', id: 'list:' + i })
  assert.equal(getEventListeners(socket, 'message').length, 1)
  send({ action: 'removeEventListener', id: 'list:50' })
  for (let i = 100; i > 0; i--) socket.reply('list:' + i)
  socket.reply('list:1')
  assert.equal(output.length, 100)
  assert.equal(output.at(-1).id, 'list:1')
  assert.ok(!output.some(item => item.id === 'list:50'))
  assert.equal(getEventListeners(socket, 'message').length, 0)
})
