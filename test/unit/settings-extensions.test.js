import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { getSettingsExtensions } from '../../src/app/lib/extensions.js'

const page = { id: 'status', title: { en: 'Status', zh: '状态' }, clientFile: join(tmpdir(), 'settings.mjs') }

test('validates settings registrations across configured extensions', () => {
  const legacy = { appExtend () {} }
  assert.equal(getSettingsExtensions([legacy], false).size, 0)
  assert.deepEqual(getSettingsExtensions([legacy, { settings: [page] }], true).get(page.id), page)
  assert.throws(() => getSettingsExtensions([{ settings: [page] }], false), /ENABLE_AUTH/)
  assert.throws(() => getSettingsExtensions([{ settings: [page] }, { settings: [page] }], true), /Duplicate settings extension ID/)
  assert.throws(() => getSettingsExtensions([{ settings: page }], true), /must be an array/)
  for (const invalid of [
    { id: '../status' },
    { title: {} },
    { title: { en: ' ' } },
    { clientFile: './settings.mjs' },
    { clientFile: 'https://example.test/settings.mjs' }
  ]) {
    assert.throws(() => getSettingsExtensions([{ settings: [{ ...page, ...invalid }] }], true))
  }
})

test('requires a live session for Settings metadata and the registered module under BASE_PATH', async t => {
  const cwd = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 'electerm-settings-'))
  t.after(async () => {
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  })
  const clientFile = join(dir, 'settings.mjs')
  const moduleText = 'export const createPage = () => () => null\n'
  const password = 'settings-test-password'
  await Promise.all([
    writeFile(clientFile, moduleText),
    writeFile(join(dir, 'package.json'), '{"type":"module"}'),
    writeFile(join(dir, 'config.js'), `
      export const extensions = ${JSON.stringify([{ settings: [{ ...page, clientFile }] }])}
      export class Db { findOne () { return null } }
    `)
  ])
  process.chdir(dir)
  Object.assign(process.env, {
    BASE_PATH: '/electerm',
    DB_TYPE: 'custom',
    ENABLE_AUTH: '1',
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: '',
    SERVER_PASS: password
  })
  const { createApp } = await import('../../src/app/server/server.js')
  const app = await createApp()
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const request = (path, options) => fetch(origin + '/electerm/api' + path, options)
  const constants = '/get-constants'
  const asset = '/settings-extensions/status'
  for (const path of [constants, asset]) {
    const res = await request(path)
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }
  const login = await request('/login', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const options = { headers: { cookie } }
  const metadata = await request(constants, options)
  assert.equal(metadata.headers.get('cache-control'), 'no-store')
  assert.deepEqual((await metadata.json()).settingsExtensions, [{ id: page.id, title: page.title }])
  const module = await request(asset, options)
  assert.equal(module.status, 200)
  assert.match(module.headers.get('content-type'), /javascript/)
  assert.equal(module.headers.get('cache-control'), 'no-store')
  assert.equal(await module.text(), moduleText)
  assert.equal((await request('/settings-extensions/unknown', options)).status, 404)
  assert.equal((await request('/logout', { method: 'POST', headers: { cookie, origin } })).status, 204)
  assert.equal((await request(constants, options)).status, 401)
  assert.equal((await request(asset, options)).status, 401)
})
