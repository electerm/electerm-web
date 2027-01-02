import { test } from 'node:test'
import { getEventListeners } from 'node:events'
import assert from 'node:assert/strict'

test('startup retries a blocked common socket and preserves static and prefixed file icons', async t => {
  const { loadWebSession } = await import('../../src/client/web-components/web-session.ts')
  const constants = { extIconPath: '/icons/', config: {}, fsConstants: {}, settingsLinks: [{ id: 'custom' }] }
  globalThis.window = {
    et: { url: path => path, wsOpened: false },
    pre: {},
    reqs: { fs: {} },
    fetch: async () => Response.json(constants)
  }
  t.after(() => { delete globalThis.window })
  const store = { logined: false, hasLoginForm: true, settingsLinks: [], updateConfig () {} }
  // initWsCommon can resolve normally when the browser rejects the handshake.
  assert.equal(await loadWebSession(store, async () => {}), false)
  assert.equal(store.logined, false)
  assert.equal(store.hasLoginForm, undefined)
  assert.equal(store.authChecked, true)
  assert.equal(store.fetchingUser, false)
  assert.deepEqual(store.settingsLinks, [])
  const connect = async () => { window.et.wsOpened = true }
  assert.equal(await loadWebSession(store, connect), true)
  assert.equal(store.logined, true)
  assert.deepEqual(store.settingsLinks, constants.settingsLinks)
  assert.equal(window.pre.extIconPath, '/icons/')

  window.et.extIconPath = '/web/icons/'
  assert.equal(await loadWebSession(store, connect), true)
  assert.equal(window.pre.extIconPath, '/web/icons/')
})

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

test('CSS zoom and split layout use the same mobile breakpoint in both directions', async t => {
  const { resizeWebLayout } = await import('../../src/client/web-components/web-layout.ts')
  let zoom = 1.5
  const widths = []
  const store = {
    layout: 'c2',
    storeAssign (update) { Object.assign(this, update) },
    setLayout (layout) { this.layout = layout }
  }
  globalThis.window = {
    store,
    document: { documentElement: { classList: { toggle: (name, value) => widths.push([name, value]) } } },
    innerWidth: 800,
    innerHeight: 600,
    screen: { width: 1920, height: 1080 },
    api: { getZoomFactor: () => zoom },
    requestAnimationFrame: callback => callback()
  }
  t.after(() => { delete globalThis.window })
  resizeWebLayout()
  assert.deepEqual([store.innerWidth, store.height, store.isMobile, store.layout], [533, 400, true, 'c1'])
  window.innerWidth = 560
  zoom = 0.75
  store.setLayout('c2')
  resizeWebLayout()
  assert.deepEqual([store.innerWidth, store.height, store.isMobile, store.layout], [747, 800, false, 'c2'])
  window.innerWidth = 760
  resizeWebLayout()
  assert.deepEqual(widths, [
    ['web-narrow-settings', true],
    ['web-narrow-settings', true],
    ['web-narrow-settings', false]
  ])
})

test('web zoom converts popup geometry to layout pixels and keeps noVNC at native scale', async t => {
  const properties = new Map()
  const style = { setProperty: (key, value) => properties.set(key, value) }
  globalThis.window = { et: {}, dispatchEvent () {} }
  globalThis.document = { documentElement: { style } }
  globalThis.DOMRect = class {
    constructor (x, y, width, height) {
      Object.assign(this, { x, y, width, height })
    }
  }
  t.after(() => {
    delete globalThis.DOMRect
    delete globalThis.document
    delete globalThis.window
  })
  const { api } = await import('../../src/client/web-components/web-api.ts?geometry')
  for (const zoom of [1.5, 0.75, 1]) {
    api.setZoomFactor(zoom)
    assert.equal(Number(properties.get('--web-surface-zoom')) * zoom, 1)
    const rect = { x: 48, y: 60, width: 480, height: 360 }
    const popup = api.layoutRect({ getBoundingClientRect: () => rect })
    assert.deepEqual({ ...popup }, { x: 48 / zoom, y: 60 / zoom, width: 480 / zoom, height: 360 / zoom })
  }
})

test('terminal selection, mouse reporting and drag scrolling use unzoomed cell offsets', async t => {
  const { adaptTerminalMouse } = await import('../../src/client/web-components/xterm-mouse.ts')
  let zoom = 1
  globalThis.window = { api: { getZoomFactor: () => zoom } }
  t.after(() => { delete globalThis.window })
  const element = { getBoundingClientRect: () => ({ left: 50, top: 30 }) }
  const mouse = {
    getCoords (event, target, cols, rows, selection) {
      const { left, top } = target.getBoundingClientRect()
      return [event.clientX - left, event.clientY - top, cols, rows, selection]
    },
    getMouseReportCoords (event) {
      return [Math.floor((event.clientX - 50) / 10), Math.floor((event.clientY - 30) / 20)]
    }
  }
  const selection = {
    _screenElement: element,
    _getMouseEventScrollAmount (event) { return Math.max(0, event.clientY - 30 - 80) }
  }
  const term = { _core: { _mouseCoordsService: mouse, _selectionService: selection } }
  adaptTerminalMouse(term)
  adaptTerminalMouse(term)
  for (zoom of [1, 1.5, 0.75]) {
    const point = Object.freeze({ clientX: 50 + 72 * zoom, clientY: 30 + 68 * zoom })
    assert.deepEqual(mouse.getCoords(point, element, 40, 4, true), [72, 68, 40, 4, true])
    assert.deepEqual(mouse.getMouseReportCoords(point, element), [7, 3])
    assert.equal(selection._getMouseEventScrollAmount(point), 0)
    assert.equal(selection._getMouseEventScrollAmount({ ...point, clientY: 30 + 90 * zoom }), 10)
  }
})

test('the worker handles blocked connections and routes immediate and concurrent SFTP replies', async t => {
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
    constructor (url) {
      super()
      if (new URL(url).pathname === '/common/s') throw new DOMException('Blocked', 'SecurityError')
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
  send({ action: 'create', id: 's', persist: true, args: ['common', 's', '', { host: 'localhost', port: 80 }] })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(output.splice(0), [{ action: 'close', id: 's' }])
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
