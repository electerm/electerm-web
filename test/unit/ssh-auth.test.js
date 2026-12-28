import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('SSH supports both orders of password and key authentication', { timeout: 10000 }, async t => {
  // The server resolves its default identity directory at module load.
  const home = await mkdtemp(join(os.tmpdir(), 'electerm-auth-'))
  t.mock.method(os, 'homedir', () => home)
  t.after(() => rm(home, { recursive: true, force: true }))
  const { default: ssh2 } = await import('../../src/app/server/ssh2.js')
  const { terminalSsh } = await import('../../src/app/server/session-ssh.js')
  const key = ssh2.utils.generateKeyPairSync('ed25519')
  const publicKey = ssh2.utils.parseKey(key.public).getPublicSSH()
  await mkdir(join(home, '.ssh'))
  // No companion .pub file, as on a host that only has the private key.
  await writeFile(join(home, '.ssh', 'id_ed25519'), key.private, { mode: 0o600 })
  const host = '127.0.0.1'
  const hostKey = ssh2.utils.generateKeyPairSync('ed25519')

  for (const order of [['publickey', 'password'], ['password', 'publickey']]) {
    await t.test(order.join(' then '), async t => {
      const accepted = []
      const server = new ssh2.Server({ hostKeys: [hostKey.private] }, client => {
        let stage = 0
        client.on('authentication', ctx => {
          if (ctx.method !== order[stage]) return ctx.reject([order[stage]])
          if (ctx.method === 'publickey') {
            assert.deepEqual(ctx.key.data, publicKey)
            if (!ctx.signature) return ctx.accept()
          } else {
            assert.equal(ctx.password, 'fixture')
          }
          accepted.push(ctx.method)
          if (++stage === order.length) return ctx.accept()
          ctx.reject([order[stage]], true)
        })
      })
      server.listen(0, host)
      await once(server, 'listening')
      t.after(() => server.close())
      const ws = {
        s (msg) { assert.equal(msg.options.mode, 'confirm') },
        once (reply) { queueMicrotask(() => reply({ results: ['trust'] })) }
      }
      const term = await terminalSsh({
        host, port: server.address().port, username: 'user', password: 'fixture', useSshAgent: false, enableSsh: false
      }, ws)
      term.kill()
      assert.deepEqual(accepted, order)
    })
  }
})

test('SSH keyboard-interactive only offers to save the accepted account password', { timeout: 10000 }, async t => {
  const home = await mkdtemp(join(os.tmpdir(), 'electerm-pam-'))
  t.mock.method(os, 'homedir', () => home)
  t.after(() => rm(home, { recursive: true, force: true }))
  const { default: ssh2 } = await import('../../src/app/server/ssh2.js')
  const { terminalSsh } = await import('../../src/app/server/session-ssh.js')
  const host = '127.0.0.1'
  const key = ssh2.utils.generateKeyPairSync('ed25519')
  const password = { prompt: 'Password:' }
  const code = { prompt: 'One-time password:' }

  async function login (rounds, options = {}) {
    const dialogs = []
    const answers = []
    const server = new ssh2.Server({ hostKeys: [key.private] }, client => {
      client.on('authentication', ctx => {
        if (ctx.method !== 'keyboard-interactive') return ctx.reject(['keyboard-interactive'])
        function ask (index) {
          const { prompt, instructions = '' } = rounds[index]
          ctx.prompt([{ prompt, echo: false }], 'PAM', instructions, ([answer]) => {
            answers.push(answer)
            if (index + 1 < rounds.length) ask(index + 1)
            else ctx.accept()
          })
        }
        ask(0)
      })
    })
    server.listen(0, host)
    await once(server, 'listening')
    let value
    const ws = {
      s (msg) {
        if (msg.options.mode === 'confirm') {
          value = 'trust'
        } else {
          dialogs.push(msg)
          value = 'answer-' + dialogs.length
        }
      },
      once (reply) { queueMicrotask(() => reply({ results: [value] })) }
    }
    try {
      const term = await terminalSsh({
        host,
        port: server.address().port,
        username: 'alice',
        identityFiles: [],
        useSshAgent: false,
        enableSsh: false,
        bookmarkPasswordRequest: 'bookmark',
        ...options
      }, ws)
      term.kill()
      return { dialogs, answers, accepted: term.acceptedPasswordPrompt }
    } finally {
      server.close()
    }
  }

  const separate = await login([password, code])
  assert.equal(separate.dialogs[0].options.bookmarkPasswordRequest, 'bookmark')
  assert.equal(separate.dialogs[0].options.bookmarkUsername, 'alice')
  assert.equal(separate.dialogs[1].options.bookmarkPasswordRequest, undefined)
  assert.equal(separate.accepted, separate.dialogs[0].id)

  const corrected = await login([password, password])
  assert.equal(corrected.accepted, corrected.dialogs[1].id)

  const combined = await login([{ ...password, instructions: 'Append your OTP without spaces.' }, password])
  assert.ok(combined.dialogs.every(d => !d.options.bookmarkPasswordRequest))
  assert.equal(combined.accepted, undefined)

  const ordinary = await login([code], { password: 'account' })
  assert.deepEqual(ordinary.answers, ['answer-1'])
  assert.equal(ordinary.accepted, undefined)
  const mfa = await login([code], { password: 'fixture-code', isMFA: true })
  assert.deepEqual(mfa.answers, ['fixture-code'])
  assert.equal(mfa.dialogs.length, 0)
  assert.equal(mfa.accepted, undefined)

  const automated = await login([password], { interactiveValues: 'fixture-value' })
  assert.deepEqual(automated.answers, ['fixture-value'])
  assert.equal(automated.dialogs.length, 0)
  assert.equal(automated.accepted, undefined)
})
