import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import fsFunctions from '../../src/app/common/fs-functions.js'
import sanitize from '../../src/app/common/sanitize-filename.js'
import { fsExport } from '../../src/app/lib/fs.js'

test('transfer names stay within 255 UTF-8 bytes and escape Windows devices after shortening', () => {
  assert.equal(sanitize('a*b.txt'), 'a_b.txt')
  assert.equal(sanitize('CON.txt'), '_CON.txt')
  assert.equal(sanitize('LPT²'), 'LPT²_')
  assert.equal(sanitize('CONIN$'), 'CONIN$_')
  assert.equal(sanitize('😀'.repeat(90) + '.txt'), '😀'.repeat(62) + '.txt')
  assert.equal(sanitize('a.' + '😀'.repeat(80)), 'a.' + '😀'.repeat(63))
  const name = sanitize('AUXx.' + 'é'.repeat(125) + 'x')
  assert.equal(name, '_AU.' + 'é'.repeat(125) + 'x')
  assert.equal(Buffer.byteLength(name), 255)
  assert.equal(sanitize(name), name)
})

test('RDP saves all clipboard chunks through the web file API without overwriting an existing file', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'electerm-rdp-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const bridge = Object.fromEntries(fsFunctions.map(name => [name, fsExport[name]]))
  bridge.encodeUint8Array = data => Buffer.from(data).toString('base64')
  global.window = { api: {}, ironRdp: {}, fs: bridge }
  t.after(() => { delete global.window })
  const { FileTransferManager } = await import('../../src/client/electerm-react/components/rdp/file-transfer.js')
  const manager = new FileTransferManager(() => ({}), assert.fail)
  const bytes = Buffer.alloc(300000, 0x61)
  bytes.fill(0x62, 262144)
  manager.requestContents = async (_, flags, position, size) => {
    if (flags === 1) {
      const length = Buffer.alloc(8)
      length.writeBigUInt64LE(BigInt(bytes.length))
      return length
    }
    return bytes.subarray(position, position + size)
  }
  await fs.writeFile(join(dir, 'a_b.txt'), 'existing')
  const item = { name: 'a*b.txt', bytes: 0 }
  await manager.downloadFile(dir, item, {})
  assert.equal(item.status, 'done')
  assert.equal(item.savedPath, join(dir, 'a_b (1).txt'))
  assert.deepEqual(await fs.readFile(item.savedPath), bytes)
  assert.equal(await fs.readFile(join(dir, 'a_b.txt'), 'utf8'), 'existing')
  assert.equal((await fs.readdir(dir)).length, 2)
})

test('publishing on a filesystem without hard links still creates the destination exclusively', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'electerm-publish-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'download.part')
  const target = join(dir, 'download')
  await fs.writeFile(source, 'done')
  t.mock.method(fs, 'link', async () => { throw Object.assign(new Error(), { code: 'EXDEV' }) })
  await fsExport.publishFile(source, target)
  await fs.writeFile(source, 'another')
  await assert.rejects(fsExport.publishFile(source, target), { code: 'EEXIST' })
  assert.equal(await fs.readFile(target, 'utf8'), 'done')
})
