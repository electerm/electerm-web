import log from '../common/log.js'
import uid from '../common/uid.js'
import expressWs from 'express-ws'
import { supportsLocalCwd, watchLocalCwd, replyStartupLocalCwd } from '../server/local-cwd.js'
import { normalizeExitStatus } from '../common/exit-status.js'
import { initWs } from '../server/dispatch-center.js'
import { remoteViewer } from '../server/remote-viewer.js'
import {
  terminals
} from '../server/remote-common.js'
import { zmodemManager } from '../server/zmodem.js'
import { trzszManager } from '../server/trzsz.js'
import { xmodemManager } from '../server/xmodem.js'

// True when the buffered data ends mid-way through a multi-byte UTF-8
// sequence (CJK chars are 3 bytes). Slow SSH servers (embedded router CLIs)
// often deliver one char split across TCP segments; flushing such a buffer
// right away would push a partial char to the client. Only the tail of the
// last buffer is inspected (at most 4 bytes), so this is O(1).
function hasIncompleteTrailingUtf8 (bufs) {
  const last = bufs[bufs.length - 1]
  if (!last) {
    return false
  }
  const buf = Buffer.isBuffer(last) ? last : Buffer.from(last)
  const len = buf.length
  if (!len) {
    return false
  }
  // Count trailing continuation bytes (10xxxxxx), at most 3
  let cont = 0
  while (cont < 3 && cont < len && (buf[len - 1 - cont] & 0xc0) === 0x80) {
    cont++
  }
  const leadIdx = len - 1 - cont
  if (leadIdx < 0) {
    // Whole buffer is continuation bytes; the lead byte was in a chunk that
    // was already flushed, so holding can not reassemble anything.
    return false
  }
  const lead = buf[leadIdx]
  if (lead < 0xc0) {
    // ASCII last byte, or stray continuations after ASCII: nothing to wait for
    return false
  }
  // Expected continuation count for this lead byte:
  // 110xxxxx -> 1, 1110xxxx -> 2, 11110xxx -> 3
  const needed = lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3
  return cont < needed
}

function closeFailedSession (ws, err) {
  log.error('Failed to start remote session', err)
  ws.close(1011, 'Failed to start remote session')
}

export function wsRoutes (app, auth) {
  const wsInstance = expressWs(app, undefined, {
    wsOptions: {
      verifyClient: auth.verifyClient,
      perMessageDeflate: false
    }
  })
  // `ws` re-emits the http server's listen errors on its WebSocketServer, and an
  // unhandled 'error' event there throws before the http server's own 'error'
  // listener gets a chance to run. Keep the instance reachable so a failed
  // listen can be handled instead of turning into an uncaughtException.
  app.getWss = wsInstance.getWss
  app.getWss().prependListener('connection', auth.trackSocket)
  app.ws('/remote-viewer/connect', remoteViewer)
  app.ws('/spice/:pid', function (ws, req) {
    const { query } = req
    const { pid } = req.params
    const term = terminals(pid)
    log.debug('ws: connected to spice session ->', pid)
    term.start(query, ws).catch(err => closeFailedSession(ws, err))
    ws.on('error', (err) => {
      log.error(err)
    })
  })
  app.ws('/terminals/:pid', function (ws, req) {
    const term = terminals(req.params.pid)
    if (!term) return ws.close(1008, 'Session unavailable')
    clearTimeout(term.attachTimer)
    const { pid } = term
    log.debug('ws: connected to terminal ->', pid)

    // Tabs reuse their pid on reconnect. Transfers belong to this attachment.
    const transferId = uid()
    const dataBuffer = []
    let bufferedBytes = 0
    let sendTimeout = null
    // Time of the last actual flush. Lets a chunk arriving after an idle gap
    // (keystroke echo, command result) skip the coalescing delay entirely,
    // so only chunks arriving inside an active burst (floods) pay the 10ms
    // wait. Mirrors the client-side coalescing fast path.
    let lastFlushTime = 0
    const flushIntervalMs = 10

    // Auto-trigger XMODEM when the serial device sends a marker message.
    // The serial-shell.js sends these markers when the user types tx/rx.
    function detectXmodemMarker (text) {
      const txMatch = text.match(/\[XMODEM:TX:(.+?)\]/)
      if (txMatch) {
        ws.s({
          action: 'xmodem-event',
          event: 'auto-trigger-receive',
          name: txMatch[1]
        })
        return
      }
      const rxMatch = text.match(/\[XMODEM:RX\]/)
      if (rxMatch) {
        ws.s({
          action: 'xmodem-event',
          event: 'auto-trigger-send'
        })
      }
    }

    const flushBufferedData = () => {
      if (!dataBuffer.length) {
        sendTimeout = null
        return
      }
      lastFlushTime = Date.now()
      const combinedData = Buffer.concat(dataBuffer, bufferedBytes)
      dataBuffer.length = 0
      bufferedBytes = 0

      // Write to log (keep this)
      term.writeLog(combinedData)

      // Detect XMODEM auto-trigger markers from serial device
      if (term.port) {
        detectXmodemMarker(combinedData.toString('utf8'))
      }

      // Check for zmodem escape sequence before sending to client
      const zmodemConsumed = zmodemManager.handleData(transferId, combinedData, term, ws)
      if (zmodemConsumed) {
        sendTimeout = null
        return
      }

      // Check for trzsz magic key before sending to client
      const trzszConsumed = trzszManager.handleData(transferId, combinedData, term, ws)
      if (trzszConsumed) {
        sendTimeout = null
        return
      }

      // Check for xmodem protocol before sending to client
      const xmodemConsumed = xmodemManager.handleData(transferId, combinedData, term, ws)
      if (xmodemConsumed) {
        sendTimeout = null
        return
      }

      // Not zmodem, trzsz, or xmodem data, send to WebSocket
      ws.send(combinedData)
      sendTimeout = null
    }

    // Create ws.s function for zmodem to send messages to client
    ws.s = (data) => {
      ws.send(JSON.stringify(data))
    }

    term._detachTerminalSocket?.()

    let cwdWatcher
    const onTermData = function (data) {
      cwdWatcher?.refresh()
      // Check if zmodem session is active and handle data
      if (zmodemManager.isActive(transferId)) {
        // Let zmodem handle the data, but still log it
        term.writeLog(data)
        zmodemManager.handleData(transferId, data, term, ws)
        return
      }

      // Check if trzsz session is active and handle data
      if (trzszManager.isActive(transferId)) {
        // Let trzsz handle the data, but still log it
        term.writeLog(data)
        trzszManager.handleData(transferId, data, term, ws)
        return
      }

      // Check if xmodem session is active and handle data.
      // For serial terminals (term.port exists) a raw port listener (registered below)
      // bypasses rxLineEnding transformation and feeds raw bytes to xmodem.
      if (xmodemManager.isActive(transferId)) {
        if (!term.port) {
          // Non-serial fallback (should not normally happen)
          term.writeLog(data)
          xmodemManager.handleData(transferId, data, term, ws)
        }
        return
      }

      // Detect XMODEM auto-trigger markers from serial device
      if (term.port) {
        const text = Buffer.isBuffer(data) ? data.toString('utf8') : data
        detectXmodemMarker(text)
      }

      const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data)
      const shouldBypassBatch = chunk.length > 16384

      // Bypass batching for very large chunks to avoid parser desync.
      if (shouldBypassBatch) {
        if (sendTimeout) {
          clearTimeout(sendTimeout)
          sendTimeout = null
        }
        if (dataBuffer.length) {
          flushBufferedData()
        }
        term.writeLog(chunk)
        const zmodemConsumed = zmodemManager.handleData(transferId, chunk, term, ws)
        if (zmodemConsumed) {
          return
        }
        const trzszConsumed = trzszManager.handleData(transferId, chunk, term, ws)
        if (trzszConsumed) {
          return
        }
        const xmodemConsumed = xmodemManager.handleData(transferId, chunk, term, ws)
        if (xmodemConsumed) {
          return
        }
        ws.send(chunk)
        return
      }

      // Buffer incoming data instead of sending immediately for normal text workload
      dataBuffer.push(chunk)
      bufferedBytes += chunk.length

      // Idle fast path: if nothing has been flushed within the coalescing
      // window, this is the start of a new burst (or a lone interactive
      // echo) rather than a continuation of a flood - send it right away
      // instead of paying the fixed delay. Only chunks arriving while a
      // burst is already in flight (elapsed < flushIntervalMs) get batched.
      const elapsed = Date.now() - lastFlushTime
      if (elapsed >= flushIntervalMs) {
        // Never fast-flush a buffer that ends mid-way through a multi-byte
        // UTF-8 char: a slow peer (router CLI) may deliver one char split
        // across TCP segments, and the remaining bytes usually land within a
        // few ms. Hold one coalescing window so they get concatenated first
        // (the completing chunk then flushes immediately via this same fast
        // path). Bounded by the timeout, so it can not stick.
        if (hasIncompleteTrailingUtf8(dataBuffer)) {
          if (!sendTimeout) {
            sendTimeout = setTimeout(flushBufferedData, flushIntervalMs)
          }
          return
        }
        if (sendTimeout) {
          clearTimeout(sendTimeout)
          sendTimeout = null
        }
        flushBufferedData()
        return
      }

      // If no timeout is pending, schedule a batched send
      if (!sendTimeout) {
        sendTimeout = setTimeout(flushBufferedData, flushIntervalMs - elapsed)
      }
    }
    term.on('data', onTermData)

    // Serial UI output (hex view lines, a view redraw, the byte cursor) is
    // the received bytes drawn another way, not new output: it goes out in
    // order with the data but around the log and the zmodem/xmodem parsers.
    // See TerminalSerial.show().
    const onUiData = function (data) {
      const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data)
      if (sendTimeout) {
        clearTimeout(sendTimeout)
        sendTimeout = null
      }
      // whatever was received before this goes first
      if (dataBuffer.length) {
        flushBufferedData()
      }
      if (ws.readyState === 1) {
        ws.send(chunk)
      }
    }
    term._wsUiHandler = onUiData

    // For serial terminals, register a raw data listener directly on the port to
    // feed binary XMODEM data to xmodemManager without rxLineEnding transformation.
    const onPortData = function (rawData) {
      if (xmodemManager.isActive(transferId)) {
        term.writeLog(rawData)
        xmodemManager.handleData(transferId, rawData, term, ws)
      }
    }
    term.port?.on('data', onPortData)

    let onCloseCalled = false
    // How the pty / ssh channel ended. `null` until the backend reports it, and
    // it stays null when the connection dies without an exit status, which is
    // the renderer's cue that this was not a clean exit (#4629).
    let exitStatus = null
    function onTermExit (code, signal) {
      exitStatus = normalizeExitStatus(code, signal)
    }
    if (typeof term.on === 'function') {
      try {
        term.on('exit', onTermExit)
      } catch (_) {}
    }

    const onClose = () => {
      // SSH stdout and stderr close separately. Let the other stream finish
      // delivering queued bytes unless the browser has already disconnected.
      if (term.sharedTransport && ws.readyState === 1 &&
          term.outputStreams.some(stream => stream?.readableLength && !stream.destroyed)) return
      closeSocket(true)
    }
    function closeSocket (endSession) {
      if (onCloseCalled) return
      onCloseCalled = true
      cwdWatcher?.close()
      // Deliver trailing output before the client handles the session exit.
      clearTimeout(sendTimeout)
      if (endSession && ws.readyState === 1) {
        try { flushBufferedData() } catch (_) {}
      }
      term.off('exit', onTermExit)
      term.off('data', onTermData)
      term.off(term.isLocal ? 'exit' : 'close', onClose)
      term.port?.removeListener('data', onPortData)
      delete term._wsUiHandler
      delete term._detachTerminalSocket
      dataBuffer.length = 0
      // Clean up zmodem session
      zmodemManager.destroySession(transferId)
      // Clean up trzsz session
      trzszManager.destroySession(transferId)
      // Clean up xmodem session
      xmodemManager.destroySession(transferId)
      if (endSession) {
        // Transfer teardown can send control frames. Send the exit status last.
        if (ws.readyState === 1) {
          try {
            ws.s(Object.assign({ action: 'session-exit' },
              exitStatus || normalizeExitStatus(null, null)))
          } catch (_) {}
        }
        term.kill()
        log.debug('Closed terminal ' + pid)
      }
      ws.close()
    }

    term._detachTerminalSocket = () => closeSocket(false)
    // node-pty on unix emits 'close' *before* 'exit', so a local session that
    // also listened to 'close' would report "no exit status" for a clean
    // `exit` and fall back to guessing. The pty's own 'exit' is the
    // authoritative end for a local session - node-pty guarantees it, with a
    // destroy timeout, even when the socket never closes.
    if (term.isLocal) {
      term.on('exit', onClose)
    } else {
      term.on('close', onClose)
    }

    ws.on('message', function (msg) {
      if (onCloseCalled) return
      try {
        // Check if message is a zmodem or trzsz control message (JSON)
        if (typeof msg === 'string') {
          try {
            const parsed = JSON.parse(msg)
            if (parsed.action === 'zmodem-event') {
              zmodemManager.handleMessage(transferId, parsed, term, ws)
              return
            }
            if (parsed.action === 'trzsz-event') {
              trzszManager.handleMessage(transferId, parsed, term, ws)
              return
            }
            if (parsed.action === 'xmodem-event') {
              xmodemManager.handleMessage(transferId, parsed, term, ws)
              return
            }
            if (parsed.action === 'serial-event') {
              if (typeof term.serialEvent === 'function') {
                // Flush pending bytes before switching the client and log decoders.
                if (parsed.cmd === 'encoding' && dataBuffer.length) {
                  clearTimeout(sendTimeout)
                  flushBufferedData()
                }
                term.serialEvent(parsed, ws)
                  .catch(err => log.error('serial-event', err))
              }
              return
            }
            if (parsed.action === 'get-local-cwd') {
              replyStartupLocalCwd(term, ws, parsed).catch(err => log.error(err))
              return
            }
            if (parsed.action === 'follow-local-cwd') {
              cwdWatcher?.close()
              cwdWatcher = null
              if (term.isLocal && supportsLocalCwd && parsed.enabled === true) {
                cwdWatcher = watchLocalCwd(term.term.pid, cwd => {
                  if (ws.readyState === 1) ws.s({ action: 'local-cwd', cwd })
                })
              }
              return
            }
            if (parsed.action === 'keepalive') {
              // Write \n to the PTY.  In canonical mode the TTY line discipline
              // only delivers data to read() when a newline completes the line,
              // so \x00 (NUL) sits in the buffer and never wakes bash up.
              // A newline wakes bash's read(), resets the TMOUT alarm, and bash
              // simply re-displays the prompt.  The client suppresses that echo.
              // This is a protocol-level byte sequence, not typed input, so it
              // bypasses any tx line-ending rewriting - the same reason XMODEM
              // data goes through writeRaw.
              const wake = '\n\r\x1b[K'
              if (typeof term.writeRaw === 'function') {
                term.writeRaw(wake)
              } else {
                term.write(wake)
              }
              return
            }
          } catch (e) {
            // Not JSON, treat as regular terminal input
          }
        }
        zmodemManager.handleUserInput(transferId, msg)
        term.write(msg)
      } catch (ex) {
        log.error(ex)
      }
    })

    ws.on('error', (err) => {
      log.error(err)
    })

    ws.on('close', onClose)
  })
  app.ws('/rdp/:pid', function (ws, req) {
    const { width, height } = req.query
    const term = terminals(req.params.pid)
    term.ws = ws
    term.start(width, height).catch(err => closeFailedSession(ws, err))
    const { pid } = term
    log.debug('ws: connected to rdp session ->', pid)
    ws.on('error', log.error)
  })
  app.ws('/vnc/:pid', function (ws, req) {
    const { query } = req
    const { pid } = req.params
    const term = terminals(pid)
    term.ws = ws
    term.start(query.width, query.height).catch(err => closeFailedSession(ws, err))
    log.debug('ws: connected to vnc session ->', pid)
    ws.on('error', log.error)
  })
  initWs(app)
}
