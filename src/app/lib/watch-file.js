import fs from 'node:fs'
import _ from 'lodash'

// Browser tabs have separate common sockets, even for the same signed-in user.
const watches = new WeakMap()

export function watchFile (path, owner) {
  if (owner.readyState !== 1) return
  const previous = watches.get(owner)
  if (previous?.path === path) return
  previous?.stop()

  const onWatch = _.debounce(async () => {
    try {
      const text = await fs.promises.readFile(path, 'utf8')
      notify('file-change', text)
    } catch (err) {
      if (err.code === 'ENOENT') notify('file-deleted')
      else notify('file-read-error', err.message)
    }
  }, 300)
  function notify (type, payload) {
    if (watches.get(owner)?.stop === stop && owner.readyState === 1) {
      owner.s({ type, payload })
    }
  }
  function stop () {
    watches.delete(owner)
    onWatch.cancel()
    fs.unwatchFile(path, onWatch)
    owner.off('close', stop)
  }
  fs.watchFile(path, { persistent: false }, onWatch)
  watches.set(owner, { path, stop })
  // Common sockets use once() for RPC replies. stop removes this listener.
  owner.on('close', stop)
}

export function unwatchFile (path, owner) {
  const watch = watches.get(owner)
  if (watch && watch.path === path) watch.stop()
}
