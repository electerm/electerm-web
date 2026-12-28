import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { VncClipboardSync } from '../../src/client/web-components/vnc-clipboard.js'

globalThis.window = { api: {}, et: {} }
await import('../../src/client/web-components/web-pre.js')
after(() => { delete globalThis.window })

test('clipboard failures reject instead of inserting a missing value into a quick command', async t => {
  const denied = new Error('read denied')
  const errors = []
  window.et.showErrorMessage = message => errors.push(message)
  t.after(() => {
    delete window.et.showErrorMessage
    delete navigator.clipboard
  })
  Object.defineProperty(navigator, 'clipboard', {
    value: { readText: async () => { throw denied } },
    configurable: true
  })
  await assert.rejects(window.pre.readClipboardSync(), denied)
  delete navigator.clipboard
  await assert.rejects(window.pre.readClipboardSync(), /Clipboard API not available/)
  assert.equal(errors.length, 2)
})

function session (t, readText) {
  const clipboard = { readText: t.mock.fn(readText), writeText: async () => {} }
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
  t.after(() => { delete navigator.clipboard })
  window.pre.writeClipboard('old in-app copy')
  const sent = []
  const rfb = {
    clipboardPasteFrom: text => sent.push(['clipboard', text]),
    sendKey: (...keys) => sent.push(keys)
  }
  const sync = new VncClipboardSync({
    read: window.pre.readClipboard,
    write: window.pre.writeClipboard,
    isMac: true,
    getRfb: () => rfb
  })
  const listeners = new Map()
  const element = {
    addEventListener: (event, handler) => listeners.set(event, handler),
    removeEventListener: event => listeners.delete(event)
  }
  sync.attach(element)
  t.after(() => sync.detach())
  const key = (props = {}) => listeners.get('keydown')({ key: 'v', ctrlKey: true, isTrusted: true, ...props })
  const click = () => listeners.get('mousedown')({ type: 'mousedown' })
  return { key, click, rfb, sent, sync, element, reads: () => clipboard.readText.mock.callCount() }
}

test('VNC sends current browser clipboard text before paste and modifier releases', async t => {
  const text = Promise.withResolvers()
  const { key, click, rfb, sent, sync, element } = session(t, () => text.promise)
  const original = rfb.sendKey
  key()
  rfb.sendKey(118, 'KeyV', true)
  rfb.sendKey(118, 'KeyV', false)
  rfb.sendKey(65507, 'ControlLeft', false)
  assert.deepEqual(sent, [])
  text.resolve('new external copy')
  await text.promise
  click()
  assert.equal(rfb.sendKey, original)
  assert.deepEqual(sent, [
    ['clipboard', 'new external copy'],
    [118, 'KeyV', true], [118, 'KeyV', false], [65507, 'ControlLeft', false]
  ])
  key()
  await text.promise
  assert.equal(sent.length, 4)
  sync.attach(element)
  key({ ctrlKey: false, metaKey: true })
  await text.promise
  assert.deepEqual(sent[4], ['clipboard', 'new external copy'])
})

test('a later in-app copy of the same text resumes VNC mouse sync', async t => {
  const { key, click, sent, reads } = session(t, async () => 'A')
  await window.pre.writeClipboard('A')
  key()
  await Promise.resolve()
  for (const value of ['B', 'A']) {
    await window.pre.writeClipboard(value)
    click()
  }
  assert.deepEqual(sent, [['clipboard', 'A'], ['clipboard', 'B'], ['clipboard', 'A']])
  assert.equal(reads(), 1)
})

test('VNC skips stale text on denied reads and only reads for trusted paste shortcuts', async t => {
  const { key, click, rfb, sent, reads } = session(t, async () => { throw new Error('denied') })
  key({ key: 'Control' })
  key({ key: 'c' })
  key({ isTrusted: false })
  key({ repeat: true })
  rfb.viewOnly = true
  key()
  rfb.viewOnly = false
  assert.equal(reads(), 0)
  key({ key: 'Insert', shiftKey: true, ctrlKey: false })
  rfb.sendKey(65379, 'Insert', true)
  await Promise.resolve()
  click()
  assert.equal(reads(), 1)
  assert.deepEqual(sent, [[65379, 'Insert', true]])
  await window.pre.writeClipboard('old in-app copy')
  click()
  assert.deepEqual(sent[1], ['clipboard', 'old in-app copy'])
})

test('VNC cancels an outstanding clipboard read on disconnect', async t => {
  const text = Promise.withResolvers()
  const { key, rfb, sent, sync, element } = session(t, () => text.promise)
  const original = rfb.sendKey
  key()
  rfb.sendKey(118, 'KeyV', true)
  sync.detach()
  assert.equal(rfb.sendKey, original)
  sync.attach(element)
  text.resolve('previous connection')
  await text.promise
  assert.deepEqual(sent, [])
})

test('an unanswered clipboard prompt cannot hold VNC keyboard events indefinitely', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const text = Promise.withResolvers()
  const { key, rfb, sent } = session(t, () => text.promise)
  key()
  rfb.sendKey(118, 'KeyV', true)
  t.mock.timers.tick(1500)
  assert.deepEqual(sent, [[118, 'KeyV', true]])
  text.resolve('too late')
  await text.promise
  assert.equal(sent.length, 1)
})
