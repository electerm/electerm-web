import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { fsExport } from '../../src/app/lib/fs.js'

test('fs.run disposes the login shell after success and failure', async t => {
  const mock = 'data:text/javascript,' + encodeURIComponent(`export class Bash {
    static disposed = 0
    async invokeCommand (cmd) {
      if (cmd === 'fail') throw new Error('command failed')
      return { stdout: Buffer.from(cmd) }
    }
    async dispose () { Bash.disposed++ }
  }`)
  const hook = registerHooks({
    resolve (specifier, context, next) {
      if (specifier === 'node-bash') return { shortCircuit: true, url: mock }
      return next(specifier, context)
    }
  })
  t.after(() => hook.deregister())
  const { Bash } = await import(mock)
  assert.equal(await fsExport.run('text'), 'text')
  assert.equal(Bash.disposed, 1)
  await assert.rejects(fsExport.run('fail'), /command failed/)
  assert.equal(Bash.disposed, 2)
})
