/**
 * sqlite db implementation
 * Updated to use two database files: one for 'data' table, one for others
 * conf is ignored, sqlite only needs the DB_PATH env
 */

import { cwd } from '../../common/runtime-constants.js'
import { resolve } from 'path'
import fs from 'fs'
import { tables, checkTable, toDoc, toRow } from '../common.js'
import { DatabaseSync } from 'node:sqlite'

// Define database folder and paths for two database files
const dbFolder = process.env.DB_PATH || resolve(cwd, 'data')
const baseFolder = resolve(dbFolder, 'sqlite')
const mainDbPath = resolve(baseFolder, 'electerm.db')
const dataDbPath = resolve(baseFolder, 'electerm_data.db')

// Ensure parent directory exists
if (!fs.existsSync(baseFolder)) {
  fs.mkdirSync(baseFolder, { recursive: true })
}
// Create two database instances
const mainDb = new DatabaseSync(mainDbPath)
const dataDb = new DatabaseSync(dataDbPath)

export { tables }

// Commit a new schema in one transaction per database.
try {
  dataDb.exec('CREATE TABLE IF NOT EXISTS data (_id TEXT PRIMARY KEY, data TEXT)')
  mainDb.exec('BEGIN')
  for (const table of tables) {
    if (table !== 'data') mainDb.exec(`CREATE TABLE IF NOT EXISTS \`${table}\` (_id TEXT PRIMARY KEY, data TEXT)`)
  }
  mainDb.exec('COMMIT')
} catch (err) {
  mainDb.close()
  dataDb.close()
  throw err
}

// TEXT affinity coerces a number like 42 to "42.0". Use a BLOB only for
// legacy numeric ids so they remain distinct from all existing string keys.
function bindId (id) {
  return Number.isFinite(id) ? Buffer.from(String(id)) : id
}

function readRow (row) {
  if (row?._id instanceof Uint8Array) row._id = Number(Buffer.from(row._id).toString())
  return toDoc(row)
}

// Helper function to get the appropriate database for a table
function getDatabase (dbName) {
  return dbName === 'data' ? dataDb : mainDb
}

export async function dbAction (dbName, op, ...args) {
  if (op === 'compactDatafile') {
    return
  }
  if (!checkTable(dbName)) {
    return
  }

  // Get the appropriate database for this table
  const db = getDatabase(dbName)

  if (op === 'find') {
    const sql = `SELECT * FROM \`${dbName}\``
    const stmt = db.prepare(sql)
    const rows = stmt.all()
    return (rows || []).map(readRow).filter(Boolean)
  } else if (op === 'findOne') {
    const query = args[0] || {}
    const sql = `SELECT * FROM \`${dbName}\` WHERE _id = ? LIMIT 1`
    const stmt = db.prepare(sql)
    const row = stmt.get(bindId(query._id))
    return readRow(row)
  } else if (op === 'insert') {
    const inserts = Array.isArray(args[0]) ? args[0] : [args[0]]
    const inserted = []
    const stmt = db.prepare(`INSERT OR REPLACE INTO \`${dbName}\` (_id, data) VALUES (?, ?)`)
    // SQLite writes synchronously. Commit a batch once instead
    // of waiting for a separate disk flush for every imported bookmark.
    const batch = inserts.length > 1
    if (batch) db.exec('BEGIN')
    try {
      for (const doc of inserts) {
        const { _id, data } = toRow(doc)
        stmt.run(bindId(_id), data)
        inserted.push({ ...doc, _id })
      }
      if (batch) db.exec('COMMIT')
    } catch (err) {
      if (batch && db.isTransaction !== false) db.exec('ROLLBACK')
      throw err
    }
    return Array.isArray(args[0]) ? inserted : inserted[0]
  } else if (op === 'remove') {
    const query = args[0] || {}
    const sql = `DELETE FROM \`${dbName}\` WHERE _id = ?`
    const stmt = db.prepare(sql)
    const res = stmt.run(bindId(query._id))
    return res.changes
  } else if (op === 'update') {
    const query = args[0]
    const updateObj = args[1]
    const options = args[2] || {}
    const { upsert = false } = options
    const qid = query._id ?? query.id
    const newData = updateObj.$set || updateObj
    const { _id, data } = toRow({
      _id: qid,
      ...newData
    })
    let stmt
    let res
    if (upsert) {
      stmt = db.prepare(`REPLACE INTO \`${dbName}\` (_id, data) VALUES (?, ?)`)
      res = stmt.run(bindId(_id), data)
    } else {
      stmt = db.prepare(`UPDATE \`${dbName}\` SET data = ? WHERE _id = ?`)
      res = stmt.run(data, bindId(qid))
    }
    return res.changes
  }
}

export function createDb () {
  return {
    tables,
    dbAction,
    close () {
      mainDb.close()
      dataDb.close()
    }
  }
}
