import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cwd } from '../common/runtime-constants.js'

export async function getConf () {
  const url = pathToFileURL(resolve(cwd, 'config.js'))
  try {
    return await import(url)
  } catch (err) {
    // Only config.js itself is optional. A broken configured login extension
    // must stop startup rather than silently reverting to password-only login.
    if (err.code === 'ERR_MODULE_NOT_FOUND' && err.url === url.href) {
      try {
        await lstat(url)
      } catch (statError) {
        if (statError.code === 'ENOENT') return {}
        throw statError
      }
    }
    throw err
  }
}
