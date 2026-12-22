import { Duplex, Readable } from 'node:stream'
import { resolve } from 'node:path'
import fs from 'node:fs/promises'
import * as tar from 'tar'

// Google Drive on Windows accepts the open but fails the first mapped write,
// leaving files smaller than 512 KiB empty (#3502). Only change tar's view of
// the flags, retaining O_NOFOLLOW and the native defaults on other platforms.
const extractFs = process.platform === 'win32'
  ? { ...fs, constants: { ...fs.constants, UV_FS_O_FILEMAP: 0 } }
  : fs

// ssh2-scp uses Node streams for backpressure, pause, resume and cancellation.
function create (options, files) {
  const pack = new tar.Pack({
    ...options,
    cwd: resolve(options.cwd),
    platform: process.platform === 'win32' ? 'win32' : 'posix',
    // Skip sockets, FIFOs and devices as tar 7 did. Keep actual read errors
    // fatal so a partial archive cannot be reported as a successful upload.
    filter (name, stat) {
      if (!stat.isFile() && !stat.isDirectory() && !stat.isSymbolicLink()) return false
      return !options.filter || options.filter(name, stat)
    },
    strict: true,
    fs
  })
  for (const file of files) pack.add(file)
  pack.end()
  return Readable.from(pack, { objectMode: false })
}

function extract (options) {
  return Duplex.from(async source => {
    // tar returns its iterator at the end marker. Keep the pipeline open to
    // consume any trailing record padding and propagate late transport errors.
    const input = { [Symbol.asyncIterator]: () => ({ next: () => source.next() }) }
    await tar.extract({ ...options, fs: extractFs, input })
    while (!(await source.next()).done) { /* discard padding */ }
  })
}

export { create as c, extract as x }
