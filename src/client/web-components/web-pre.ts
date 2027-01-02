import * as path from './path.ts'

const {
  ipcOnEvent,
  ipcOffEvent,
  runGlobalAsync,
  getZoomFactor,
  setZoomFactor,
  runSync
} = window.api

// The renderer creates the actual filesystem client after the preload
// bridge. Forward its callback adapters lazily so they share the same socket.
type Callback<T = unknown> = (error?: unknown, value?: T) => void
export interface FileSystem {
  stat(path: string, cb: Callback): void
  access(path: string, ...args: [Callback] | [number, Callback]): void
  open(path: string, flags: string, ...args: [Callback<number>] | [number, Callback<number>]): void
  read(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null, cb: (err?: unknown, size?: number, bytes?: Uint8Array) => void): void
  close(fd: number, cb: Callback): void
  readdir(path: string, cb: Callback<string[]>): void
  write(fd: number, buffer: Uint8Array, cb: Callback): void
  realpath(path: string, cb: Callback<string>): void
  mkdir(path: string, options?: object | number): Promise<unknown>
}

window.log = window.console
let clipboardRevision = 0

export const pre = {
  join: path.join,
  basename: path.basename,
  resolve: (...args: string[]) => {
    return path.resolve(...args.map(d => d || ''))
  },
  transferKeys: [
    'pause',
    'resume',
    'destroy'
  ],
  osInfo: (): { k: string, v: string }[] | undefined => window.pre.osInfoData,
  extIconPath: window.et.extIconPath,
  // where a bookmark icon stored in <data dir>/icons is served from
  // (src/app/routes/icon.js); a browser cannot read the path itself
  iconServePath: window.et.iconServePath || (window.et.basePath || '') + '/api/icon/',
  // and the folder behind it, so the client can tell a downloaded icon from a
  // path that has no url and still needs the fs bridge
  iconDir: window.et.iconDir || '',
  readClipboard: () => {
    return window.et.clipboard || ''
  },
  getClipboardRevision: () => clipboardRevision,

  writeClipboard: (str: string) => {
    window.et.clipboard = str
    clipboardRevision++
    if (!navigator.clipboard) {
      window.et.showErrorMessage('Clipboard API not available')
      return
    }
    try {
      return navigator.clipboard.writeText(str)
    } catch (err) {
      window.et.showErrorMessage('Failed to copy text: ' + err)
      return undefined
    }
  },
  readClipboardSync: async function readClipboard () {
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard API not available')
      return await navigator.clipboard.readText()
    } catch (err) {
      window.et.showErrorMessage('Failed to read clipboard: ' + (err instanceof Error ? err.message : String(err)))
      // A failed read must abort commands that interpolate {{clipboard}}.
      throw err
    }
  },

  showItemInFolder: (href: string) => runSync('showItemInFolder', href),
  ipcOnEvent,
  ipcOffEvent,
  getZoomFactor,
  setZoomFactor,
  openExternal: (url: string) => {
    if (typeof url === 'string' && /^(https?|mailto):/i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  },
  runSync,
  runGlobalAsync
}

window.pre = pre

const fs: Omit<FileSystem, 'mkdir'> & {
  constants?: Record<string, number>
  mkdir(path: string, ...args: [Callback] | [object | number, Callback]): void
} = {
  stat: (...args) => window.fs.stat(...args),
  access: (path, ...args) => window.fs.access(path, ...args),
  open: (path, flags, ...args) => window.fs.open(path, flags, ...args),
  read: (...args) => window.fs.read(...args),
  close: (...args) => window.fs.close(...args),
  readdir: (...args) => window.fs.readdir(...args),
  write: (...args) => window.fs.write(...args),
  realpath: (...args) => window.fs.realpath(...args),
  mkdir: (path, ...args) => {
    const [options, cb] = args.length === 1 ? [undefined, args[0]] : args
    window.fs.mkdir(path, options).then(data => cb(undefined, data), cb)
  }
}

export const reqs = { path, fs }
window.reqs = reqs

export function webRequire<K extends keyof typeof reqs> (name: K) {
  return reqs[name]
}

webRequire.resolve = (name: string) => name
window.require = webRequire
