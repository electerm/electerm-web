import { test } from 'node:test'
import assert from 'node:assert/strict'
import iconv from 'iconv-lite'
import { TerminalSerial } from '../../src/app/server/session-serial.js'
import { SerialView } from '../../src/app/server/serial-view.js'
import { serialEncodes, serialEncoding } from '../../src/client/electerm-react/components/bookmark-form/common/encodes.js'

function setup () {
  const writes = []
  const term = new TerminalSerial({ path: '/dev/null', uid: 'test' }, null, true)
  term.port = {
    get: cb => cb(null, {}),
    write: data => writes.push(data)
  }
  term.view = new SerialView({ rows: 24 })
  const sent = []
  const ws = { readyState: 1, s: msg => sent.push(msg) }
  return { term, ws, writes, sent }
}

test('encoding changes mark the receive stream before the next port read', async () => {
  const { term, ws, sent } = setup()
  const change = term.serialEvent({ cmd: 'encoding', encode: 'gbk' }, ws)
  assert.deepEqual(sent, [{ action: 'serial-encoding', encode: 'gbk' }])
  await change
})

test('toolbar text uses the selected encoding while raw bytes stay intact', async () => {
  const { term, ws, writes, sent } = setup()
  term.txLineEnding = '\r\n'
  await term.serialEvent({ cmd: 'encoding', encode: 'gbk' }, ws)
  await term.serialEvent({ cmd: 'encoding', encode: 'invalid-encoding' }, ws)
  assert.match(sent.at(-1).error, /Unsupported serial encoding/)
  await term.serialEvent({ cmd: 'send', text: '中文' }, ws)
  assert.deepEqual([...writes[0]], [0xd6, 0xd0, 0xce, 0xc4])
  const bytes = [0, 13, 0xfe, 0xff]
  await term.serialEvent({ cmd: 'send', data: bytes }, ws)
  term.writeRaw(Buffer.from(bytes))
  term.write(Buffer.from([0x80, 0xff]))
  assert.deepEqual(writes.slice(1), [Buffer.from(bytes), Buffer.from(bytes), Buffer.from([0x80, 0xff])])
})

test('serial options support both terminal decoding and server encoding', () => {
  for (const label of serialEncodes) {
    assert.ok(iconv.encodingExists(label), label)
    assert.equal(new TextDecoder(label).decode(iconv.encode('A\r\n', label)), 'A\r\n')
  }
  assert.equal(serialEncoding('GBK'), 'gbk')
  assert.equal(serialEncoding('GB2312'), 'gb2312')
  assert.equal(serialEncoding('x-gbk'), 'gbk')
  assert.equal(serialEncoding('shift_jis'), 'shift-jis')
  assert.equal(serialEncoding('big5-hkscs'), 'big5')
  assert.equal(serialEncoding('gb18030'), 'gb18030')
  assert.equal(serialEncoding(), 'utf-8')
  assert.equal(serialEncoding('unsupported'), 'utf-8')
})

test('serial logs decode split text and reset the decoder on a live encoding change', async t => {
  const { term, ws } = setup()
  const lines = []
  term.sessionLogger = { write: line => lines.push(line) }
  term._initVtParser()
  t.after(() => term._vtTerm.dispose())
  await term.serialEvent({ cmd: 'encoding', encode: 'gbk' }, ws)
  term.writeLog(Buffer.from([0xd6]))
  term.writeLog(Buffer.from([0xd0, 0xce, 0xc4, 13, 10, 0xd6]))
  await term.serialEvent({ cmd: 'encoding', encode: 'utf-8' }, ws)
  term.writeLog(Buffer.from('你好\r\n'))
  await new Promise(resolve => term._vtTerm.write('', resolve))
  assert.deepEqual(lines, ['中文\n', '你好\n'])
})
