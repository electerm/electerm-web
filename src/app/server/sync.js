/**
 * handle sync with github/gitee
 */

import loadWindowsIntermediates from '../lib/windows-intermediates.js'
import log from '../common/log.js'
import rp from 'axios'
import { createProxyAgent } from '../lib/proxy-agent.js'

rp.defaults.proxy = false

function readStorageWarning (headers) {
  if (headers['x-sync-warn'] !== 'item-near-limit') return
  const kb = Number(headers['x-sync-item-kb'])
  const maxKb = Number(headers['x-sync-item-max-kb'])
  if (Number.isSafeInteger(kb) && Number.isSafeInteger(maxKb) && kb > 0 && kb <= maxKb) {
    return { kb, maxKb }
  }
}

async function doSync (type, func, args, token, proxy) {
  await loadWindowsIntermediates()
  // Handle WebDAV sync separately
  if (type === 'webdav') {
    const { doWebdavSync } = await import('./webdav-sync.js')
    return doWebdavSync(func, args, token, proxy)
  }
  const agent = createProxyAgent(proxy)
  const conf = agent
    ? {
        httpAgent: agent,
        httpsAgent: agent
      }
    : {
        proxy: false
      }
  const axiosInst = rp.create(conf)
  let storageWarning
  if (type === 'cloud') {
    args[0] = ''
    if (func === 'update') {
      // electerm-sync returns the response body. Read the storage warning
      // on this request's Axios instance before the headers are discarded.
      axiosInst.interceptors.response.use(response => {
        storageWarning = readStorageWarning(response.headers)
        return response
      })
    }
  }
  const { electermSync } = await import('electerm-sync')
  return electermSync(axiosInst, type, func, args, token)
    .then(r => {
      return r === 'ok' && storageWarning ? { storageWarning } : r
    })
    .catch(e => {
      log.error('sync error')
      log.error(e.message)
      return {
        error: e
      }
    })
}

export default async function wsSyncHandler (ws, msg) {
  const { id, type, args, func, token, proxy } = msg
  const res = await doSync(type, func, args, token, proxy)
  if (res.error) {
    ws.s({
      error: {
        message: 'sync error: ' + res.error.message
      },
      id
    })
  } else {
    ws.s({
      data: res,
      id
    })
  }
}
