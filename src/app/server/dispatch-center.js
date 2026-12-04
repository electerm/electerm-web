/**
 * communication between webview and app
 * run functions in seprate process, avoid using electron.remote directly
 */

import { clientAssetEvents } from '../widgets/load-widget.js'
import iconv from 'iconv-lite'
import { Sftp } from './session-sftp.js'
import { Ftp } from './session-ftp.js'
import { instSftpKeys } from '../common/constants.js'
import {
  sftp,
  transfer,
  onDestroySftp,
  onDestroyTransfer
} from './remote-common.js'
import { Transfer, transferKeys } from './transfer.js'
import { FtpTransfer } from './ftp-transfer.js'
import fs from './fs.js'
import log from '../common/log.js'
import fetch from './fetch.js'
import sync from './sync.js'
import { runSync } from '../lib/run-sync.js'
import {
  createTerm,
  testTerm,
  manageTunnel,
  resize,
  runCmd,
  execCmd,
  toggleTerminalLog,
  toggleTerminalLogTimestamp,
  setTerminalLogPath,
  startTerminalLogFile
} from './terminal-api.js'
import globalState from './global-state.js'
import { algorithmChoices } from './ssh2-supported.js'

/**
 * add ws.s function
 * @param {*} ws
 */
const wsDec = (ws) => {
  ws.s = msg => {
    try {
      ws.send(JSON.stringify(msg))
    } catch (e) {
      log.error('ws send error')
      log.error(e)
    }
  }
  ws.on('error', log.error)
  // Returns a disposer: a prompt can be taken back before it is ever answered,
  // and the listener would otherwise sit on the long-lived ws forever.
  ws.once = (callback, id) => {
    const func = (message) => {
      let arg
      try { arg = JSON.parse(message) } catch { return }
      if (id === arg?.id) {
        ws.off('message', func)
        callback(arg)
      }
    }
    ws.on('message', func)
    return () => ws.off('message', func)
  }
  ws._socket.setKeepAlive(true, 30 * 1000)
}

const commonHandlers = new Map(Object.entries({
  fetch,
  sync,
  fs,
  runSync,
  'ssh-algorithms': (ws, { id }) => ws.s({ id, data: algorithmChoices() }),
  'supported-encodings': (ws, { id, labels }) => {
    const data = labels.filter(label => typeof label === 'string' && iconv.encodingExists(label))
    ws.s({ id, data })
  },
  'create-terminal': (ws, msg) => msg.body?.termType === 'ftp' && msg.body.shareFrom === undefined
    ? ws.s({ id: msg.id, data: { pid: 'ok' } })
    : createTerm(ws, msg),
  'test-terminal': testTerm,
  'manage-ssh-tunnel': manageTunnel,
  'resize-terminal': resize,
  'toggle-terminal-log': toggleTerminalLog,
  'toggle-terminal-log-timestamp': toggleTerminalLogTimestamp,
  'set-terminal-log-path': setTerminalLogPath,
  'start-terminal-log-file': startTerminalLogFile,
  'run-cmd': runCmd,
  'exec-cmd': execCmd
}))

export function initWs (app) {
  // sftp function
  app.ws('/sftp/:id', (ws, req) => {
    wsDec(ws)
    const { id } = req.params
    ws.on('close', () => {
      onDestroySftp(id)
    })
    ws.on('message', (message) => {
      const msg = JSON.parse(message)
      const { action } = msg

      if (action === 'sftp-new') {
        const { id, terminalId, type } = msg
        globalState.getSession(terminalId)?.trackFileSocket?.(ws)
        const Cls = type === 'ftp' ? Ftp : Sftp
        sftp(id, new Cls({
          uid: id,
          terminalId,
          type
        }))
      } else if (action === 'sftp-func') {
        const { id, args, func, uid } = msg
        const inst = sftp(id)
        if (inst) {
          if (!instSftpKeys.includes(func) || typeof inst[func] !== 'function') {
            ws.s({
              id: uid,
              error: {
                message: 'invalid sftp function: ' + func,
                stack: ''
              }
            })
            return
          }
          inst[func](...args)
            .then(data => {
              ws.s({
                id: uid,
                data
              })
            })
            .catch(err => {
              ws.s({
                id: uid,
                error: {
                  message: err.message,
                  stack: err.stack
                }
              })
            })
        }
      } else if (action === 'sftp-destroy') {
        const { id } = msg
        ws.close()
        onDestroySftp(id)
      }
    })
    // end
  })

  // transfer function
  app.ws('/transfer/:id', (ws, req) => {
    wsDec(ws)
    const { id } = req.params
    const { sftpId } = req.query
    ws.on('close', () => {
      onDestroyTransfer(id, sftpId)
    })
    ws.on('message', (message) => {
      const msg = JSON.parse(message)
      const { action } = msg

      if (action === 'transfer-new') {
        const { sftpId, id, isFtp } = msg
        const session = sftp(sftpId)
        if (!session?.transfers) return ws.close(1008, 'File session unavailable')
        globalState.getSession(session.initOptions?.terminalId)?.trackFileSocket?.(ws)
        const encode = session.initOptions?.encode || 'utf8'
        const opts = Object.assign({}, msg, {
          sftp: session.sftp,
          conn: session.client,
          ftpSession: isFtp ? session : null,
          sftpId,
          ws,
          encode
        })
        const Cls = isFtp ? FtpTransfer : Transfer
        transfer(id, sftpId, new Cls(opts))
      } else if (action === 'transfer-func') {
        const { id, func, args, sftpId } = msg
        if (func === 'destroy') {
          return onDestroyTransfer(id, sftpId)
        }
        if (!transferKeys.includes(func)) {
          return
        }
        const tr = transfer(id, sftpId)
        if (!tr || typeof tr[func] !== 'function') {
          return
        }
        tr[func](...args)
      }
    })
    // end
  })

  // common functions
  app.ws('/common/s', (ws) => {
    wsDec(ws)
    globalState.addCommonWs(ws)
    const sendAssets = payload => ws.s({ type: 'widget-assets', payload })
    clientAssetEvents.on('change', sendAssets)
    ws.on('close', () => clientAssetEvents.off('change', sendAssets))
    ws.on('message', async (message) => {
      let msg
      try {
        msg = JSON.parse(message)
        const { action } = msg
        if (msg.type === 'mcp-response-back') {
          globalState.emit('mcp-response', ws, msg)
          return
        }
        // Prompt replies have only an id and are handled by their listener.
        if (!action) return
        const handler = commonHandlers.get(action)
        if (!handler) throw new Error('Unknown common action')
        await handler(ws, msg)
      } catch (e) {
        if (msg?.id) ws.s({ id: msg.id, error: { message: e.message } })
        log.error(e)
      }
    })
  })
  // end
}
