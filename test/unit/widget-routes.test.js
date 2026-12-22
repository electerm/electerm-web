import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { widgetUIRoutes } from '../../src/app/routes/widget-ui.js'
import { mountWidgetAssets } from '../../src/app/widgets/client-assets.js'

test('widget documents and declared assets handle nested paths and decode names once', async t => {
  const old = process.env.DATA_PATH
  const root = fs.mkdtempSync(join(tmpdir(), 'widget-routes-'))
  process.env.DATA_PATH = root
  t.after(() => {
    if (old === undefined) delete process.env.DATA_PATH
    else process.env.DATA_PATH = old
    fs.rmSync(root, { recursive: true, force: true })
  })
  const dir = join(root, 'widgets', 'sample')
  fs.mkdirSync(join(dir, 'ui'), { recursive: true })
  fs.writeFileSync(join(dir, 'package.json'), JSON.stringify({
    electerm: { assets: { css: ['ui/theme 100%.css'] } }
  }))
  fs.writeFileSync(join(dir, 'ui', 'theme 100%.css'), 'body { color: red }')
  fs.writeFileSync(join(dir, 'ui', 'index.html'), '<head></head>')
  fs.writeFileSync(join(dir, 'ui', 'other.css'), 'body {}')
  const app = express()
  widgetUIRoutes(app)
  mountWidgetAssets(app, (req, res, next) => req.headers.authorization ? next() : res.sendStatus(401))
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api`
  const ui = base + '/widget-ui/sample/ui/'
  const assets = base + '/widget-assets/sample/files/ui/'
  const auth = { headers: { authorization: 'test' } }
  const page = await fetch(ui + 'index.html')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /\/api\/widget-ui\/sample\/__bridge\.js/)
  const css = 'theme%20100%25.css'
  assert.equal((await fetch(ui + css)).status, 200)
  assert.equal((await fetch(assets + css)).status, 401)
  const response = await fetch(assets + css, auth)
  assert.equal(response.status, 200)
  assert.match(await response.text(), /color: red/)
  assert.equal((await fetch(assets + 'other.css', auth)).status, 404)
})
