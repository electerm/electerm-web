import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as tar from 'tar'
import { downloadSource, parseWidgetSource } from '../../src/app/widgets/user-widget-source.js'

test('widget archives strip the wrapper, exclude links, and finish writing before returning', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'electerm-widget-archive-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dest = path.join(root, 'installed')
  fs.mkdirSync(dest)
  const source = path.join(root, 'repo-sha')
  fs.mkdirSync(source)
  fs.writeFileSync(path.join(source, 'index.js'), 'widget')
  fs.writeFileSync(path.join(source, 'alias'), '')
  const http = {
    getStream: () => tar.c({
      cwd: root,
      gzip: true,
      onWriteEntry (entry) {
        if (entry.path.endsWith('/alias')) {
          entry.type = 'SymbolicLink'
          entry.linkpath = 'index.js'
        }
      }
    }, ['repo-sha'])
  }
  await downloadSource(parseWidgetSource('owner/repo'), dest, http)
  assert.deepEqual(fs.readdirSync(dest), ['index.js'])
  assert.equal(fs.readFileSync(path.join(dest, 'index.js'), 'utf8'), 'widget')
})
