import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ssh2 from '../../src/app/server/ssh2.js'
import { parseQuickConnect } from '../../src/client/electerm-react/common/parse-quick-connect.js'
import { widgetInfo, widgetRun } from '../../src/app/widgets/widget-ssh-server.js'

const { Client, Server } = ssh2

function defaultOf (name) {
  return widgetInfo.configs.find(config => config.name === name).default
}

function makeWidget (config = {}, ctx = {}) {
  return widgetRun({
    host: '127.0.0.1',
    port: 0,
    directory: os.tmpdir(),
    ...config
  }, { log: () => {}, event: () => {}, ...ctx })
}

// port 0 is what makeWidget asks for, so the real port only exists in the
// reported URL — reading it back also pins that the URL is not left at :0.
function portOf (url) {
  return Number(new URL(url).port)
}

function connect (port, password) {
  const conn = new Client()
  return new Promise((resolve, reject) => {
    conn.once('ready', () => resolve(conn))
    conn.once('error', reject)
    conn.connect({
      host: '127.0.0.1',
      port,
      username: 'test',
      password,
      readyTimeout: 10000
    })
  })
}

function tempShare (prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  return { base, directory: path.join(base, 'share') }
}

test('defaults are loopback-only, non-home, without a shipped password or command execution', () => {
  assert.equal(defaultOf('host'), '127.0.0.1')
  assert.equal(defaultOf('directory'), path.join(os.homedir(), 'electerm-ssh-share'))
  assert.equal(defaultOf('password'), '')
  assert.equal(defaultOf('enableShell'), false)
  assert.equal(defaultOf('enableExec'), false)
})

test('refuses to start without a password', async () => {
  const widget = makeWidget()
  await assert.rejects(() => widget.start(), /Set an SSH password/)
})

test('refuses the old shipped password even in saved instances', async () => {
  const widget = makeWidget({ password: 'test' })
  await assert.rejects(() => widget.start(), /shipped default SSH password/)
})

test('a generated password works, creates the share dir and stays out of status text', async () => {
  const { base, directory } = tempShare('electerm-ssh-hardened-')
  const password = 'ett_a1b2c3d4e5f6'
  const widget = makeWidget({ directory, password })
  try {
    const result = await widget.start()
    const port = portOf(result.serverInfo.url)
    assert.ok(port > 0)
    assert.ok(fs.statSync(directory).isDirectory())
    assert.equal(result.serverInfo.path, directory)
    const parsed = parseQuickConnect(result.serverInfo.url)
    assert.equal(parsed.username, 'test')
    assert.equal(parsed.password, password)
    assert.equal(parsed.enableSsh, false)
    assert.equal(parsed.enableSftp, true)
    assert.equal(result.msg, `SSH Server is running at ssh://127.0.0.1:${port}`)
    assert.doesNotMatch(result.msg, new RegExp(password))
  } finally {
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('reuses an existing share without trying to create it again', async t => {
  const { base, directory } = tempShare('electerm-ssh-existing-')
  fs.mkdirSync(directory)
  // On Windows recursive mkdir throws EPERM for an existing drive root.
  const mkdir = t.mock.method(fs, 'mkdirSync')
  const widget = makeWidget({ directory, password: 'ett_existing' })
  try {
    const result = await widget.start()
    assert.equal(result.serverInfo.path, directory)
    assert.equal(mkdir.mock.calls.some(call => call.arguments[0] === directory), false)
  } finally {
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('rejects a share path that is a regular file', async () => {
  const { base, directory } = tempShare('electerm-ssh-file-')
  fs.writeFileSync(directory, 'fixture')
  const widget = makeWidget({ directory, password: 'ett_existing' })
  try {
    await assert.rejects(widget.start(), /must be a directory/)
  } finally {
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('escapes credentials and keeps Quick Connect shell support when enabled', async () => {
  const { base, directory } = tempShare('electerm-ssh-escaped-')
  const password = 'ett_p@ss:w/rd'
  const widget = makeWidget({ directory, password, username: 'user name', enableShell: true })
  try {
    const result = await widget.start()
    const port = portOf(result.serverInfo.url)
    assert.equal(
      result.serverInfo.url,
      `ssh://user%20name:ett_p%40ss%3Aw%2Frd@127.0.0.1:${port}?encodedUserInfo=1`
    )
    assert.doesNotMatch(result.msg, /ett_/)
    const parsed = parseQuickConnect(result.serverInfo.url)
    assert.equal(parsed.username, 'user name')
    assert.equal(parsed.password, password)
    assert.equal(parsed.enableSsh, true)
  } finally {
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('preserves the interface name when binding a scoped IPv6 address', async t => {
  const host = 'fe80::1234%DevLAN'
  // Capture the bind without requiring this interface on the test machine.
  const listen = t.mock.method(Server.prototype, 'listen', () => {
    throw new Error('mock bind')
  })
  const widget = makeWidget({ host, password: 'ett_scoped' })
  await assert.rejects(widget.start(), /mock bind/)
  assert.equal(listen.mock.calls[0].arguments[1], host)
})

test('refuses a shell and exec by default', async () => {
  const { base, directory } = tempShare('electerm-ssh-gated-')
  const password = 'ett_gated123456'
  const widget = makeWidget({ directory, password })
  let conn
  try {
    const result = await widget.start()
    conn = await connect(portOf(result.serverInfo.url), password)
    // shell(false) skips the pty request so the gate is what answers
    const shellErr = await new Promise(resolve => conn.shell(false, err => resolve(err)))
    assert.match(shellErr.message, /Unable to open shell/)
    const execErr = await new Promise(resolve => conn.exec('echo should-not-run', err => resolve(err)))
    assert.ok(execErr instanceof Error)
  } finally {
    if (conn) conn.end()
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('still serves SFTP with shell and exec disabled', async () => {
  const { base, directory } = tempShare('electerm-ssh-sftp-')
  const password = 'ett_sftp123456'
  const widget = makeWidget({ directory, password })
  let conn
  try {
    const result = await widget.start()
    fs.writeFileSync(path.join(directory, 'hello.txt'), 'sftp-ok')
    const parsed = parseQuickConnect(result.serverInfo.url)
    conn = await connect(parsed.port, parsed.password)
    const body = await new Promise((resolve, reject) => {
      conn.sftp((err, sftp) => {
        if (err) return reject(err)
        sftp.readFile('hello.txt', 'utf8', (readErr, data) => {
          if (readErr) return reject(readErr)
          resolve(data)
        })
      })
    })
    assert.equal(body, 'sftp-ok')
  } finally {
    if (conn) conn.end()
    await widget.stop()
    fs.rmSync(base, { recursive: true, force: true })
  }
})
