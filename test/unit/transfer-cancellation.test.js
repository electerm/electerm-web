import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Transfer } from '../../src/app/server/transfer.js'
import { Sftp } from '../../src/app/server/session-sftp.js'
import globalState from '../../src/app/server/global-state.js'

test('canceling a transfer discards its late SFTP channel or refusal', async t => {
  for (const error of [null, new Error('SSH tab closed')]) {
    let reply
    const shared = { open: t.mock.fn() }
    const dedicated = { open: t.mock.fn(), end: t.mock.fn() }
    const transfer = new Transfer({
      sftp: shared,
      conn: { sftp (callback) { reply = callback } }
    })
    const report = t.mock.method(transfer, 'onError')
    transfer.destroy()
    transfer.kill()
    reply(error, error ? undefined : dedicated)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(dedicated.end.mock.callCount(), error ? 0 : 1)
    assert.equal(dedicated.open.mock.callCount(), 0)
    assert.equal(shared.open.mock.callCount(), 0)
    assert.equal(report.mock.callCount(), 0)
  }
})

test('closing an SFTP session while connecting cannot register it again', async t => {
  let complete
  const terminalId = 'pending-sftp-terminal'
  const uid = 'pending-sftp'
  globalState.setSession(terminalId, { conn: { sftp (callback) { complete = callback } } })
  t.after(() => globalState.removeSession(terminalId))
  for (const err of [null, new Error('Subsystem refused')]) {
    const files = new Sftp({ uid, terminalId })
    globalState.setSession(uid, files)
    const opening = files.connect({ uid, terminalId })
    files.kill()
    const end = t.mock.fn()
    complete(err, { end })
    await assert.rejects(opening)
    assert.equal(end.mock.callCount(), err ? 0 : 1)
    assert.equal(globalState.getSession(uid), undefined)
  }
})
