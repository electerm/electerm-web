import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import express from 'express'
import WebSocket from 'ws'
import { createBrowserAuth } from '../../src/app/lib/browser-auth.js'
import { tryBind } from '../../src/app/lib/free-port.js'
import { wsRoutes } from '../../src/app/routes/ws.js'
import globalState from '../../src/app/server/global-state.js'
import { firstHopOptions } from '../../src/app/server/session-ssh/hops.js'
import { bookmarkAlgorithms } from '../../src/app/server/ssh2-alg.js'
import ssh2 from '../../src/app/server/ssh2.js'

const host = '127.0.0.1'

test('reusing a jump-host bookmark keeps saved credentials with their endpoint', () => {
  const destination = { host: 'destination', password: 'destination-password', discoverSshKeysWithPassword: true, interactiveValues: 'destination-code' }
  const jump = { host: 'jump', interactiveValues: 'jump-code' }
  const bookmark = { ...destination, hasHopping: true, connectionHoppings: [jump] }
  const first = firstHopOptions(bookmark)
  assert.equal(first.password, undefined)
  assert.equal(first.discoverSshKeysWithPassword, undefined)
  assert.equal(first.connectionHoppings[0].discoverSshKeysWithPassword, true)
  assert.equal(first.interactiveValues, jump.interactiveValues)
  assert.equal(first.connectionHoppings[0].password, destination.password)
  assert.equal(first.connectionHoppings[0].interactiveValues, destination.interactiveValues)
  assert.deepEqual(bookmark.connectionHoppings, [jump])
})

test('SSH offers compatibility choices last on the first attempt and honors per-hop restrictions', () => {
  const defaults = bookmarkAlgorithms({})
  assert.ok(defaults.cipher.indexOf('aes128-ctr') < defaults.cipher.indexOf('aes128-cbc'))
  assert.ok(defaults.serverHostKey.indexOf('ssh-ed25519') < defaults.serverHostKey.indexOf('ssh-rsa'))
  const bookmark = { cipher: ['aes256-ctr', 'unknown', 'aes128-ctr'] }
  assert.deepEqual(bookmarkAlgorithms(bookmark).cipher, ['aes256-ctr', 'aes128-ctr'])
  assert.throws(() => bookmarkAlgorithms({ kex: ['unknown'] }), { code: 'ERR_SSH_ALGORITHMS' })
  const first = firstHopOptions({ ...bookmark, hasHopping: true, connectionHoppings: [{ cipher: ['aes192-ctr'] }] })
  assert.deepEqual(first.cipher, ['aes192-ctr'])
  assert.deepEqual(first.connectionHoppings[0].cipher, bookmark.cipher)
})

test('the web client can manage a live SSH tunnel and receives final output before exit', { timeout: 10000 }, async t => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'electerm-web-ssh-'))
  t.mock.method(os, 'homedir', () => home)
  t.after(() => rm(home, { recursive: true, force: true }))

  const shells = []
  let execBanner = ''
  let serveDirectory = false
  let connections = 0
  let disconnected
  const key = ssh2.utils.generateKeyPairSync('ed25519')
  const ssh = new ssh2.Server({ hostKeys: [key.private] }, client => {
    connections++
    disconnected = once(client, 'close')
    client.on('authentication', auth => {
      if (auth.method === 'password' && auth.password === 'fixture') auth.accept()
      else auth.reject(['password'])
    })
    client.on('session', accept => {
      const session = accept()
      session.on('pty', accept => accept())
      session.on('shell', accept => { shells.push(accept()) })
      // Model a gateway that leaves the subsystem request unanswered.
      session.on('sftp', accept => {
        if (!serveDirectory) return
        const files = accept()
        let reads = 0
        files.on('OPENDIR', id => files.handle(id, Buffer.from('dir')))
        files.on('READDIR', id => {
          if (reads++ === 2) return files.status(id, ssh2.utils.sftp.STATUS_CODE.EOF)
          const names = Array.from({ length: 160 }, (_, i) => ({
            filename: reads + '-' + i, longname: '', attrs: {}
          }))
          files.name(id, names)
        })
        files.on('CLOSE', id => files.status(id, ssh2.utils.sftp.STATUS_CODE.OK))
      })
      session.on('exec', (accept, reject, { command }) => {
        if (command !== 'echo electerm-sftp-check') return reject()
        const stream = accept()
        stream.write(execBanner + 'electerm-sftp-check\n')
        stream.exit(0)
        stream.end()
      })
    })
    client.on('tcpip', accept => {
      const channel = accept()
      channel.pipe(channel)
    })
  })
  ssh.listen(0, host)
  await once(ssh, 'listening')
  t.after(() => ssh.close())

  const app = express()
  wsRoutes(app, createBrowserAuth({ HOST: host }, ''))
  const web = app.listen(0, host)
  await once(web, 'listening')
  t.after(() => {
    for (const socket of app.getWss().clients) socket.terminate()
    web.close()
  })
  const addr = host + ':' + web.address().port
  const connect = route => new WebSocket('ws://' + addr + route, { origin: 'http://' + addr })
  const common = connect('/common/s')
  await once(common, 'open')
  let sequence = 0
  function request (payload, control = common) {
    const id = String(++sequence)
    return new Promise((resolve, reject) => {
      function onMessage (raw) {
        const reply = JSON.parse(raw)
        if (reply.id !== id) return
        control.off('message', onMessage)
        if (reply.error) reject(new Error(reply.error.message))
        else resolve(reply.data)
      }
      control.on('message', onMessage)
      control.send(JSON.stringify({ id, ...payload }))
    })
  }
  let promptId
  common.on('message', raw => {
    const msg = JSON.parse(raw)
    if (msg.action !== 'session-interactive') return
    if (msg.options.mode === 'confirm') {
      common.send(JSON.stringify({ id: msg.id, results: ['trust'] }))
    } else {
      assert.equal(msg.options.bookmarkPasswordRequest, 'bookmark-request')
      assert.equal(msg.options.bookmarkUsername, 'user')
      promptId = msg.id
      common.send(JSON.stringify({ id: msg.id, results: ['fixture'] }))
    }
  })

  const { supported, defaults } = await request({ action: 'ssh-algorithms' })
  assert.ok(defaults.kex.every(name => supported.kex.includes(name)))
  const hybrid = ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com']
    .filter(name => supported.kex.includes(name))
  assert.deepEqual(defaults.kex.slice(0, hybrid.length), hybrid)
  assert.ok(supported.serverHostKey.includes('ssh-ed25519'))

  const encodings = await request({ action: 'supported-encodings', labels: ['utf8', 'gbk', 'unknown-encoding', null] })
  assert.deepEqual(encodings, ['utf8', 'gbk'])

  const sshPageOwner = 'original-page'
  const { pid, shareToken, acceptedPasswordPrompt } = await request({
    action: 'create-terminal',
    sshPageOwner,
    body: {
      host,
      port: ssh.address().port,
      username: 'user',
      bookmarkPasswordRequest: 'bookmark-request',
      identityFiles: [],
      useSshAgent: false,
      termType: 'ssh'
    }
  })
  t.after(() => globalState.getSession(pid)?.kill())
  assert.ok(promptId)
  assert.equal(acceptedPasswordPrompt, promptId)
  const connectionsAfterLogin = connections
  await t.test('a stalled file panel can fall back only with clean exec output', async () => {
    for (const [id, banner] of [['noisy-files', 'welcome\n'], ['clean-files', '']]) {
      execBanner = banner
      const files = connect('/sftp/' + id)
      await once(files, 'open')
      files.send(JSON.stringify({ action: 'sftp-new', id, terminalId: pid }))
      const reply = once(files, 'message')
      files.send(JSON.stringify({
        action: 'sftp-func',
        id,
        uid: 'open',
        func: 'connect',
        args: [{ terminalId: pid, readyTimeout: 300 }]
      }))
      const result = JSON.parse((await reply)[0])
      if (banner) assert.match(result.error.message, /SFTP handshake timed out/)
      else assert.equal(result.data, 'ok')
      const closed = once(files, 'close')
      files.close()
      await closed
    }
  })
  await t.test('the file socket loads and accepts a directory before continuing its cursor', async () => {
    serveDirectory = true
    const id = 'paged-files'
    const files = connect('/sftp/' + id)
    await once(files, 'open')
    const call = async (func, ...args) => {
      const reply = once(files, 'message')
      files.send(JSON.stringify({ action: 'sftp-func', id, uid: func, func, args }))
      const msg = JSON.parse((await reply)[0])
      assert.equal(msg.error, undefined)
      return msg.data
    }
    files.send(JSON.stringify({ action: 'sftp-new', id, terminalId: pid }))
    const account = await call('connect', { terminalId: pid }, { returnAccount: true })
    assert.match(account.fileRoute, /^[0-9a-f]{64}:sftp:utf8$/)
    assert.deepEqual(account, { username: 'user', fileRoute: account.fileRoute, listPage: true, discardDirectory: true })
    const first = await call('listPage', '/')
    assert.equal(first.items.length, 160)
    assert.ok(first.cursor)
    assert.equal(await call('acceptDirectory', first.cursor), true)
    assert.equal(await call('discardDirectory', first.cursor), false)
    const last = await call('listPage', '/', first.cursor)
    assert.equal(last.items[0].name, '2-0')
    assert.equal(last.cursor, null)
    files.close()
    await once(files, 'close')
  })
  const manage = (command, args) => request({ action: 'manage-ssh-tunnel', pid, request: { command, ...args } })
  const port = await tryBind(0)
  const tunnel = { sshTunnel: 'forwardLocalToRemote', sshTunnelLocalPort: String(port), sshTunnelRemotePort: 80 }
  const [entry] = await manage('add', { tunnel })
  assert.equal(entry.status, 'running')
  assert.equal(entry.temporary, true)
  assert.deepEqual(await manage('list'), [entry])
  const socket = net.connect(port, host)
  t.after(() => socket.destroy())
  socket.write('through SSH')
  const [echo] = await once(socket, 'data')
  assert.equal(echo.toString(), 'through SSH')
  const row = { tunnelId: entry.id }
  assert.equal((await manage('stop', row))[0].status, 'stopped')
  assert.equal((await manage('start', row))[0].status, 'running')
  assert.deepEqual(await manage('remove', row), [])

  const previous = connect('/terminals/' + pid)
  await once(previous, 'open')
  const detached = once(previous, 'close')
  const terminal = connect('/terminals/' + pid)
  const frames = []
  terminal.on('message', data => frames.push(data))
  await once(terminal, 'open')
  await detached
  assert.deepEqual(await manage('list'), [])
  const reconnected = connect('/common/s')
  await once(reconnected, 'open')
  const share = (owner, token) => request({
    action: 'create-terminal',
    sshPageOwner: owner,
    body: { termType: 'ssh', shareFrom: { pid, token } }
  }, reconnected)
  assert.ok(shareToken)
  await assert.rejects(share('other-page', shareToken), /unavailable/)
  await assert.rejects(share(sshPageOwner, 'incorrect'), /unavailable/)
  const sibling = await share(sshPageOwner, shareToken)
  t.after(() => globalState.getSession(sibling.pid)?.kill())
  assert.notEqual(sibling.shareToken, shareToken)
  assert.equal(connections, connectionsAfterLogin)
  assert.equal(sibling.acceptedPasswordPrompt, undefined)
  const other = connect('/terminals/' + sibling.pid)
  await once(other, 'open')
  const update = once(reconnected, 'message')
  await request({
    action: 'manage-ssh-tunnel',
    pid: sibling.pid,
    sshPageOwner,
    request: { command: 'add', tunnel }
  }, reconnected)
  const [raw] = await update
  const event = JSON.parse(raw)
  assert.equal(event.tabId, pid)
  assert.equal(event.update.sshTunnelResults[0].status, 'running')
  const closed = once(terminal, 'close')
  const [shell, siblingShell] = shells
  shell.write('last ')
  shell.write('line')
  shell.exit(0)
  shell.end()
  await closed
  const exit = frames.findIndex(frame => typeof frame === 'string' && JSON.parse(frame).action === 'session-exit')
  assert.ok(exit >= 0)
  assert.deepEqual(JSON.parse(frames[exit]), { action: 'session-exit', known: true, code: 0, signal: null })
  assert.equal(Buffer.concat(frames.slice(0, exit).filter(Buffer.isBuffer)).toString(), 'last line')
  await assert.rejects(manage('list'), /SSH session disconnected/)
  await assert.rejects(share(sshPageOwner, shareToken), /unavailable/)
  await t.test('late file requests receive errors against the original request ID', async () => {
    const id = 'late-files'
    const files = connect('/sftp/' + id)
    await once(files, 'open')
    const open = async uid => {
      const reply = once(files, 'message')
      files.send(JSON.stringify({
        action: 'sftp-func', id, uid, func: 'connect', args: [{ terminalId: pid }]
      }))
      const result = JSON.parse((await reply)[0])
      assert.equal(result.id, uid)
      return result.error.message
    }
    assert.equal(await open('missing'), 'File session unavailable')
    files.send(JSON.stringify({ action: 'sftp-new', id, terminalId: pid }))
    assert.equal(await open('disconnected'), 'SSH session disconnected')
    files.close()
    await once(files, 'close')
  })
  const output = once(other, 'message')
  siblingShell.write('still connected')
  assert.equal((await output)[0].toString(), 'still connected')
  other.close()
  await disconnected
})
