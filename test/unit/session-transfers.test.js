import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileType } from 'basic-ftp'
import { createApprovedNames, consumeApprovedName } from '../../src/app/common/approved-file-names.js'
import { fsExport } from '../../src/app/lib/fs.js'
import { watchFile, unwatchFile } from '../../src/app/lib/watch-file.js'
import { initWs } from '../../src/app/server/dispatch-center.js'
import { FtpSession } from '../../src/app/server/session-ftp.js'
import { Sftp } from '../../src/app/server/session-sftp.js'
import { XmodemSession } from '../../src/app/server/xmodem.js'
import { ftpAccount, sftpFileRoute } from '../../src/app/server/file-route.js'

async function fixture (t) {
  const dir = await mkdtemp(join(tmpdir(), 'electerm-transfer-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'sample')
  await writeFile(path, 'hello')
  return path
}

test('creating a file preserves existing local, SFTP and FTP contents', async t => {
  const path = await fixture(t)
  await assert.rejects(fsExport.touch(path), { code: 'EEXIST' })
  assert.equal(await readFile(path, 'utf8'), 'hello')
  const session = new Sftp({}, null, true)
  session.sftp = {
    open (name, mode, cb) {
      assert.equal(mode, 'wx')
      cb(Object.assign(new Error('failure'), { code: 4 }))
    }
  }
  session.lstat = async () => ({ mode: 0o100644 })
  await assert.rejects(session.touch('sample'), /already exists/)

  const ftp = new FtpSession({})
  const created = []
  ftp.withOperationClient = run => run({
    hasEntry: async name => name === 'sample',
    async appendFrom (stream, name) {
      assert.deepEqual(await stream.toArray(), [])
      created.push(name)
    }
  })
  await assert.rejects(ftp.touch('sample'), /already exists/)
  await ftp.touch('new')
  assert.deepEqual(created, ['new'])
})

test('FTP and SFTP directory removal unlink a symbolic link without listing its target', async () => {
  const removed = []
  const ftp = new FtpSession({})
  ftp.withOperationClient = run => run({
    list: async path => {
      assert.equal(path, '/parent')
      return [{ type: FileType.SymbolicLink, name: 'link' }]
    },
    remove: name => removed.push(name)
  })
  await ftp.rmdir('/parent/link/')
  await assert.rejects(ftp.rmdir('/'), /Invalid directory/)
  const sftp = new Sftp({}, null, true)
  sftp.lstat = async () => ({ mode: 0o120777 })
  sftp.list = assert.fail
  sftp.rm = name => removed.push(name)
  await sftp.removeDirectoryRecursively('/symlink')
  await assert.rejects(sftp.rmdir('C:/'), /Invalid directory/)
  assert.deepEqual(removed, ['/parent/link', '/symlink'])
})

test('file clipboard routes distinguish transport, account, proxy and encoding', () => {
  const route = options => ftpAccount({ host: 'files.test', user: 'alice', ...options }).fileRoute
  assert.equal(route(), route({ port: '21', encode: 'utf-8' }))
  assert.notEqual(route(), route({ secure: true }))
  assert.notEqual(route(), route({ user: 'bob' }))
  assert.notEqual(route(), route({ proxy: 'http://proxy.test:3128' }))
  assert.equal(sftpFileRoute('id', 'utf-8'), sftpFileRoute('id', 'UTF8'))
  assert.notEqual(sftpFileRoute('id', 'utf-8'), sftpFileRoute('id', 'gbk'))
  assert.notEqual(sftpFileRoute('id'), sftpFileRoute('id', 'utf8', true))
})

test('batch transfers consume each approved filename exactly once after sanitizing', () => {
  const files = createApprovedNames(['file?.txt', 'file?.txt'])
  assert.equal(consumeApprovedName(files, '.profile'), false)
  assert.equal(consumeApprovedName(files, 'file_.txt'), true)
  assert.equal(consumeApprovedName(files, 'file?.txt'), true)
  assert.equal(consumeApprovedName(files, 'file_.txt'), false)
  assert.equal(consumeApprovedName(createApprovedNames([]), 'other'), false)
  assert.equal(consumeApprovedName(createApprovedNames(), 'manual'), true)
})

test('XMODEM retries the same block, waits for the final ACK and restores the prompt', { timeout: 3000 }, async t => {
  const path = await fixture(t)
  const writes = []
  const events = []
  const output = []
  const session = new XmodemSession({ write: bytes => writes.push(bytes) }, { s: msg => events.push(msg.event) })
  t.after(() => session.cancel())
  session.startSend()
  session.handleData(Buffer.from('C'), data => output.push(data.toString()))
  const done = session.setSendFiles([{ path }])
  assert.equal(writes.length, 1)
  session.handleData(Buffer.from([0x15]))
  assert.deepEqual(writes[1], writes[0])
  session.handleData(Buffer.from([0x06, 0x06]))
  assert.deepEqual(writes.at(-1), Buffer.from([0x04]))
  assert.equal(session.isActive(), true)
  session.handleData(Buffer.from('\x06$ '))
  await done
  assert.deepEqual(events.slice(-2), ['file-complete', 'session-end'])
  assert.deepEqual(output, ['$ '])
})

test('file watches are isolated by browser and stop on socket close', { timeout: 5000 }, async t => {
  const path = await fixture(t)
  const watchers = new Map()
  const { default: fs } = await import('node:fs')
  t.mock.method(fs, 'watchFile', (path, options, cb) => watchers.set(cb, path))
  t.mock.method(fs, 'unwatchFile', (path, cb) => watchers.delete(cb))
  const routes = new Map()
  initWs({ ws: (path, handler) => routes.set(path, handler) })
  function page () {
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1,
      _socket: { setKeepAlive () {} },
      send (json) { this.emit('sent', JSON.parse(json)) }
    })
    // Common sockets replace EventEmitter.once with the RPC reply helper.
    routes.get('/common/s')(socket)
    return socket
  }
  const first = page()
  const second = page()
  const closeListeners = second.listenerCount('close')
  const received = new Promise(resolve => second.on('sent', resolve))
  watchFile(path, first)
  watchFile(path, second)
  assert.equal(watchers.size, 2)
  for (const notify of watchers.keys()) notify()
  first.emit('close')
  unwatchFile('previous', second)
  assert.equal(watchers.size, 1)
  assert.deepEqual(await received, { type: 'file-change', payload: 'hello' })
  unwatchFile(path, second)
  assert.equal(watchers.size, 0)
  assert.equal(second.listenerCount('close'), closeListeners)
  second.emit('close')
})

test('the development picker uses Windows paths without a PLATFORM override', async t => {
  const { default: os } = await import('node:os')
  t.mock.method(os, 'platform', () => 'win32')
  const platform = process.env.PLATFORM
  process.env.PLATFORM = ''
  t.after(() => {
    if (platform === undefined) delete process.env.PLATFORM
    else process.env.PLATFORM = platform
    delete globalThis.window
  })
  const { isWin } = await import('../../build/vite/common.js?windows')
  globalThis.window = { et: { isWin } }
  const path = await import('../../src/client/web-components/path.ts')
  assert.equal(path.resolve('C:\\Users\\alice', '..'), 'C:\\Users')
  assert.equal(path.basename('C:\\Users\\alice'), 'alice')
})

test('web file paths use the server platform and preserve drive and share roots', async t => {
  const path = await import('../../src/client/web-components/path.ts')
  globalThis.window = { et: { isWin: true } }
  t.after(() => { delete globalThis.window })
  assert.equal(path.resolve('C:/Users/test', '..'), 'C:\\Users')
  assert.equal(path.resolve('C:/', '..'), 'C:\\')
  assert.equal(path.resolve('C:/folder', 'D:/tmp'), 'D:\\tmp')
  assert.equal(path.resolve('\\\\host\\share\\folder', '..', 'file'), '\\\\host\\share\\file')
  assert.equal(path.join('\\\\host\\share', 'file'), '\\\\host\\share\\file')
  assert.equal(path.basename('C:/Users/file.txt', '.zip'), 'file.txt')
  window.et.isWin = false
  assert.equal(path.resolve('/tmp', 'a\\b'), '/tmp/a\\b')
  assert.equal(path.resolve('/tmp', '/other', '..'), '/')
  assert.equal(path.resolve('/tmp', 'C:folder'), '/tmp/C:folder')
})
