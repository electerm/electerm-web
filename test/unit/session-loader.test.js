import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { build } from 'vite'

const protocols = ['ssh', 'ftp', 'telnet', 'serial', 'local', 'rdp', 'vnc', 'spice']

// import(modulePath) works in Node but leaves no dependency for a bundler
// to include. Keep the modules external here to inspect the import graph.
test('bundlers can discover all lazy session and mobile widget imports', async () => {
  async function imports (entry) {
    const { output } = await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        write: false,
        ssr: 'src/app/' + entry,
        rolldownOptions: { external: id => id.startsWith('.') }
      }
    })
    return output.find(chunk => chunk.isEntry).dynamicImports.sort()
  }

  const widgets = ['batch-op', 'local-file-server', 'local-ftp-server', 'mcp-server', 'rename']
  assert.deepEqual(await imports('server/session.js'), protocols.map(type => 'session-' + type + '.js').sort())
  assert.deepEqual(await imports('widgets/load-widget.js'), widgets.map(id => 'widget-' + id + '.js'))
})

test('sessions load the chosen protocol on demand for both open and test', async t => {
  const loads = []
  const hooks = registerHooks({
    resolve (name, context, next) {
      if (!context.parentURL?.endsWith('/server/session.js') || !name.startsWith('./session-')) {
        return next(name, context)
      }
      loads.push(name)
      const source = `
        export const terminal = (...args) => [${JSON.stringify(name)}, ...args]
        export const testConnection = terminal
      `
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) }
    }
  })
  t.after(() => hooks.deregister())
  const { terminal, testConnection } = await import('../../src/app/server/session.js')
  await assert.rejects(terminal({ type: 'ftp', shareFrom: 'tab' }), /Source SSH connection unavailable/)
  assert.deepEqual(loads, [])

  const socket = {}
  const owner = {}
  for (const type of protocols) {
    const options = { termType: type, type: 'other' }
    const file = `./session-${type}.js`
    assert.deepEqual(await terminal(options, socket, owner), [file, options, socket, owner])
    assert.deepEqual(await testConnection({ type }, socket), [file, { type }, socket])
  }
  for (const type of [undefined, 'unknown', 'constructor', '__proto__']) {
    const options = { type, shareFrom: 'tab' }
    assert.deepEqual(await terminal(options, socket, owner), ['./session-ssh.js', options, socket, owner])
  }
})

test('disabled local terminals neither seed bookmarks nor start a shell', async t => {
  const old = process.env.DISABLE_LOCAL_TERMINAL
  process.env.DISABLE_LOCAL_TERMINAL = '1'
  t.after(() => {
    if (old === undefined) delete process.env.DISABLE_LOCAL_TERMINAL
    else process.env.DISABLE_LOCAL_TERMINAL = old
  })
  const { getDefaultLocalBookmarks } = await import('../../src/app/upgrade/default-local-bookmarks.js')
  const { terminal, testConnection } = await import('../../src/app/server/session.js')
  assert.deepEqual(getDefaultLocalBookmarks(), [])
  await assert.rejects(terminal({ type: 'local' }), /Local terminal is disabled/)
  await assert.rejects(testConnection({ type: 'local' }), /Local terminal is disabled/)
})
