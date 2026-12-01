import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import { resolve } from 'path'
import { testDbContract } from './db-contract.js'

// always sandbox db files in a temp dir, never touch the real data folder
const tmpDbDir = fs.mkdtempSync(resolve(os.tmpdir(), 'electerm-db-sqlite-test-'))
process.env.DB_PATH = tmpDbDir
process.env.DB_TYPE = 'sqlite'

const { dbAction, getTables, loadDb } = await import('../../src/app/db/index.js')

after(() => {
  fs.rmSync(tmpDbDir, { recursive: true, force: true })
})

test('sqlite: loadDb with DB_TYPE=sqlite', async () => {
  const db = await loadDb(undefined, 'sqlite')
  assert.equal(typeof db.dbAction, 'function')
  assert.ok(Array.isArray(db.tables))
  assert.ok(db.tables.includes('bookmarks'))
  assert.ok(db.tables.includes('data'))
})

test('sqlite: default db type is sqlite when no config', async () => {
  delete process.env.DB_TYPE
  const db = await loadDb({})
  assert.ok(Array.isArray(db.tables))
  assert.ok(db.tables.includes('bookmarks'))
  process.env.DB_TYPE = 'sqlite'
})

test('sqlite: getTables from entry point', async () => {
  const tables = await getTables()
  assert.ok(tables.includes('bookmarks'))
})

test('sqlite: unknown table resolves without error', async () => {
  const result = await dbAction('no-such-table', 'find')
  assert.equal(result, undefined)
})

testDbContract(dbAction, 'bookmarks', 'sqlite')

test('a concurrent legacy settings save preserves the migrated AI selection', async () => {
  const { saveUserConfig } = await import('../../src/app/lib/user-config.js')
  const key = { _id: 'userConfig' }
  const legacy = { apiKeyAI: 'fixture', modelAI: 'old-model' }
  await dbAction('data', 'insert', { ...key, ...legacy })
  await Promise.all([
    saveUserConfig({ activeAIConfigId: 'profile', fontSize: 18 }),
    saveUserConfig({ ...legacy, scrollback: 500 })
  ])
  assert.deepEqual(await dbAction('data', 'findOne', key), {
    ...key, activeAIConfigId: 'profile', fontSize: 18, scrollback: 500
  })
})
