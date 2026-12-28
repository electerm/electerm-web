/**
 * run cmd with terminal
 */

import { supportsLocalCwd } from './local-cwd.js'
import { terminals } from './remote-common.js'
import { terminal, testConnection, supportsLocalShellIntegration } from './session.js'
import { isDev } from '../common/runtime-constants.js'

export async function runCmd (ws, msg) {
  const { id, pid, cmd } = msg
  const term = terminals(pid)
  let txt = ''
  if (term) {
    txt = await term.runCmd(cmd)
  }
  ws.s({
    id,
    data: txt
  })
}

// Structured command execution: unlike runCmd, returns
// { stdout, stderr, exitCode, timedOut } from a dedicated exec channel.
// In electerm-web sessions live in-process (see remote-common.js), so the
// session's execCommand(cmd, options) is called directly instead of going
// through a child-process proxy.
export async function execCmd (ws, msg) {
  const { id, pid, cmd, timeoutMs } = msg
  const term = terminals(pid)
  if (!term || typeof term.execCommand !== 'function') {
    ws.s({
      id,
      error: {
        message: 'Exec channel not supported for this session type'
      }
    })
    return
  }
  try {
    const result = await term.execCommand(cmd, { timeoutMs })
    ws.s({
      id,
      data: result
    })
  } catch (err) {
    ws.s({
      id,
      error: {
        message: err.message,
        stack: err.stack
      }
    })
  }
}

export async function manageTunnel (ws, { id, pid, request, sshPageOwner }) {
  try {
    const term = terminals(pid)
    if (!term) throw new Error('SSH session disconnected')
    if (!term.manageTunnel) throw new Error('SSH tunnels unavailable for this session')
    const data = await term.manageTunnel(request, ws, sshPageOwner)
    ws.s({ id, data })
  } catch (err) {
    ws.s({ id, error: { message: err.message } })
  }
}

export function resize (ws, msg) {
  const { id, pid, cols, rows } = msg
  const term = terminals(pid)
  if (term) {
    term.resize(cols, rows)
  }
  ws.s({
    id,
    data: 'ok'
  })
}

export function toggleTerminalLog (ws, msg) {
  const { id, pid } = msg
  const term = terminals(pid)
  if (term) {
    term.toggleTerminalLog()
  }
  ws.s({
    id,
    data: 'ok'
  })
}

export function toggleTerminalLogTimestamp (ws, msg) {
  const { id, pid } = msg
  const term = terminals(pid)
  if (term) {
    term.toggleTerminalLogTimestamp()
  }
  ws.s({
    id,
    data: 'ok'
  })
}

export function setTerminalLogPath (ws, msg) {
  const { id, pid, logPath } = msg
  const term = terminals(pid)
  if (term) {
    term.setTerminalLogPath(logPath)
  }
  ws.s({
    id,
    data: 'ok'
  })
}

export function startTerminalLogFile (ws, msg) {
  const { id, pid, logFilePath, addTimeStampToTermLog } = msg
  const term = terminals(pid)
  if (term) {
    term.startTerminalLogFile(logFilePath, addTimeStampToTermLog)
  }
  ws.s({
    id,
    data: 'ok'
  })
}

export function createTerm (ws, msg) {
  const { id, body } = msg
  terminal(body, ws, msg.sshPageOwner)
    .then(r => {
      const data = { pid: r.pid }
      if (r.acceptedPasswordPrompt) data.acceptedPasswordPrompt = r.acceptedPasswordPrompt
      if (r.shareToken) data.shareToken = r.shareToken
      if (isDev) data.port = process.env.PORT
      if (r.isLocal && supportsLocalCwd) {
        data.supportsLocalCwd = true
        data.supportsStartupCwd = true
      }
      if (r.isLocal && !supportsLocalShellIntegration()) data.supportsShellIntegration = false
      ws.s({
        id,
        data
      })
    })
    .catch(err => {
      ws.s({
        id,
        error: {
          message: err.message,
          stack: err.stack
        }
      })
    })
}

export function testTerm (ws, msg) {
  const { id, body } = msg
  testConnection(body, ws)
    .then(data => {
      if (data) {
        ws.s({
          id,
          data
        })
      } else {
        ws.s({
          id,
          error: {
            message: 'test failed',
            stack: 'test failed'
          }
        })
      }
    })
    .catch(err => {
      ws.s({
        id,
        error: {
          message: err.message || 'test failed',
          stack: err.stack || 'test failed'
        }
      })
    })
}
