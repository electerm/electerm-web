import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FTPError, parseList } from 'basic-ftp'
import { FtpClientWrapper } from '../../src/app/server/ftp-client.js'
import { Ftp } from '../../src/app/server/session-ftp.js'
import { Sftp } from '../../src/app/server/session-sftp.js'

const ms = Date.UTC(2025, 11, 31, 23, 30, 45)
const legacyRow = '-rw-r--r-- 1 owner group 5 Dec 31 23:30 file'

test('FTP listing returns immediately available times and stat resolves legacy times on demand', async () => {
  const ftp = new Ftp({})
  for (const [row, expectedLookups] of [
    ['type=file;size=5;modify=20251231233045; file', 0],
    [legacyRow, 1]
  ]) {
    let lookups = 0
    const client = {
      list: async () => parseList(row),
      lastMod: async path => {
        assert.equal(path, '/dir/file')
        lookups++
        return new Date(ms)
      }
    }
    const [file] = await ftp.list('/dir', client)
    assert.equal(lookups, 0)
    assert.equal(file.modifyTime, expectedLookups ? undefined : ms)
    assert.equal((await ftp.stat('/dir/file', client)).modifyTime, ms)
    assert.equal(lookups, expectedLookups)
  }
})

test('FTP preserves LIST text when MDTM is unsupported and stops retrying it', async () => {
  const ftp = new Ftp({})
  const client = new FtpClientWrapper()
  let lookups = 0
  client.client.list = async () => parseList(legacyRow + '\n' + legacyRow.replace('file', 'other'))
  client.client.lastMod = async () => {
    lookups++
    throw new FTPError({ code: 502, message: 'Not implemented' })
  }
  const files = await ftp.list('/dir', client)
  assert.equal(files.length, 2)
  for (const file of files) {
    assert.equal(file.modifyTime, undefined)
    assert.equal(file.rawModifyTime, 'Dec 31 23:30')
  }
  assert.equal(lookups, 0)
  for (const file of files) {
    const stat = await ftp.stat('/dir/' + file.name, client)
    assert.equal(stat.rawModifyTime, file.rawModifyTime)
  }
  assert.equal(lookups, 1)
})

test('SFTP distinguishes a missing timestamp from the Unix epoch', async () => {
  const sftp = new Sftp({})
  sftp.sftp = {
    readdir: (path, cb) => cb(null, [{ filename: 'file', attrs: { mtime: 0 } }])
  }
  const [file] = await sftp.list('/')
  assert.equal(file.modifyTime, 0)
  assert.equal(file.accessTime, undefined)
})
