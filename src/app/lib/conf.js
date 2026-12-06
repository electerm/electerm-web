import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cwd } from '../common/runtime-constants.js'

export async function getConf () {
  const url = pathToFileURL(resolve(cwd, 'config.js')).href
  try {
    return await import(url)
  } catch (err) {
    // Only config.js itself is optional. A broken configured login extension
    // must stop startup rather than silently reverting to password-only login.
    if (err.code === 'ERR_MODULE_NOT_FOUND' && err.url === url) return {}
    throw err
  }
}
