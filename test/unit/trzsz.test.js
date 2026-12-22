import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TrzszTransfer } from 'trzsz2'
import { TrzszSession } from '../../src/app/server/trzsz.js'

test('TRZSZ accepts a split PTY echo before the upload configuration', { timeout: 4000 }, async t => {
  let action
  const session = new TrzszSession({ write: data => { action = data } }, {})
  t.after(() => session.destroy())
  const peer = new TrzszTransfer(data => session.handleData(Buffer.from('\n' + data)), false)
  const ready = Promise.withResolvers()
  const waitForFiles = session._waitForFiles.bind(session)
  session._waitForFiles = () => {
    ready.resolve()
    return waitForFiles()
  }
  session.handleData(Buffer.from('::TRZSZ:TRANSFER:R:1.0.0:test\r\n'))
  peer.addReceivedData(Buffer.from(action))
  await peer.recvAction()
  session.handleData(Buffer.from(action.slice(0, 3)))
  session.handleData(Buffer.from(action.slice(3, -1) + '\r'))
  // The final newline of the echo and the configuration share one read.
  await peer.sendConfig({}, [], undefined, 0)
  await ready.promise
})

test('TRZSZ forwards a different first line and only filters the first echo', () => {
  for (const first of ['#ACT:other', '#ACT:mine']) {
    const session = new TrzszSession({}, {})
    const received = []
    session.transfer = { addReceivedData: data => received.push(data) }
    session.actionEcho = { action: Buffer.from('#ACT:mine') }
    session.addTransferData(Buffer.from(first + '\n'))
    session.addTransferData(Buffer.from('#ACT:mine\n'))
    assert.equal(Buffer.concat(received).toString(), first === '#ACT:mine' ? '#ACT:mine\n' : first + '\n#ACT:mine\n')
  }
})
