import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLocalEnv } from '../../build/bin/create-local-env.js'

test('install creates a local .env once and preserves existing settings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'electerm-env-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const env = join(root, '.env')
  await writeFile(join(root, '.sample.env'), 'HOST=127.0.0.1')
  createLocalEnv(root)
  assert.equal(await readFile(env, 'utf8'), 'HOST=127.0.0.1')
  await writeFile(env, 'DB_PATH=custom')
  createLocalEnv(root)
  assert.equal(await readFile(env, 'utf8'), 'DB_PATH=custom')
})
