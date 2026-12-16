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
