import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { getSettingsLinks } from '../../src/app/lib/extensions.js'

const link = { id: 'status', title: { en: 'Status', zh: '状态' }, path: '/status-settings/?view=overview#status' }

test('validates settings registrations across configured extensions', () => {
  const legacy = { appExtend () {} }
  assert.deepEqual(getSettingsLinks([legacy], false), [])
  assert.deepEqual(getSettingsLinks([legacy, { settings: [link] }], true), [link])
  assert.throws(() => getSettingsLinks([{ settings: [link] }], false), /ENABLE_AUTH/)
  assert.throws(() => getSettingsLinks([{ settings: [link] }, { settings: [link] }], true), /Duplicate settings extension ID/)
  assert.throws(() => getSettingsLinks([{ settings: link }], true), /must be an array/)
  for (const invalid of [
    { id: '../status' },
    { title: {} },
    { title: { en: ' ' } },
    { path: './settings/' },
    { path: 'https://example.test/settings/' },
    { path: '//example.test/settings/' },
    { path: '/\\example.test/settings/' },
    { path: '/.//example.test/settings/' }
  ]) {
    assert.throws(() => getSettingsLinks([{ settings: [{ ...link, ...invalid }] }], true))
  }
})

test('serves Settings links and extension-owned pages under BASE_PATH with a live session', async t => {
  const cwd = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 'electerm-settings-'))
  t.after(async () => {
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  })
  const html = '<!doctype html><title>Settings from the extension</title>'
  const password = 'settings-test-password'
  await Promise.all([
    writeFile(join(dir, 'package.json'), '{"type":"module"}'),
    writeFile(join(dir, 'config.js'), `
      export const extensions = [{
        settings: ${JSON.stringify([link])},
        appExtend (app, requireSession) {
          app.get('/status-settings/', requireSession, (req, res) => res.type('html').send(${JSON.stringify(html)}))
        }
      }]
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
  const request = (path, options) => fetch(origin + '/electerm' + path, options)
  const constants = '/api/get-constants'
  for (const path of [constants, link.path]) {
    const res = await request(path)
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }
  const login = await request('/api/login', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const options = { headers: { cookie } }
  const metadata = await request(constants, options)
  assert.equal(metadata.headers.get('cache-control'), 'no-store')
  assert.deepEqual((await metadata.json()).settingsLinks, [link])
  const page = await request(link.path, options)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /text\/html/)
  assert.equal(await page.text(), html)
  assert.equal((await request('/api/logout', { method: 'POST', headers: { cookie, origin } })).status, 204)
  assert.equal((await request(constants, options)).status, 401)
  assert.equal((await request(link.path, options)).status, 401)
})
