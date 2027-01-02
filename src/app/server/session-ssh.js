import iconv from 'iconv-lite'
import { randomUUID } from 'node:crypto'
import log from '../common/log.js'
import pick from 'lodash/pick.js'
import { TerminalBase } from './session-base.js'
import { commonExtends } from './session-common.js'
import globalState from './global-state.js'
import { SshTunnelManager } from './ssh-tunnel-manager.js'
import { createSessionChannels } from './session-ssh/session-channels.js'
import { sshRoute } from './file-route.js'
import { connectFirst } from './session-ssh/connect.js'
import { connectHops, firstHopOptions } from './session-ssh/hops.js'
import { InteractivePrompts } from './session-ssh/prompts.js'
import { prepareX11 } from './x11.js'

const utf8Aliases = new Set(['utf-8', 'utf8', 'utf-8-strict'])

class TerminalSsh extends TerminalBase {
  constructor (options, ws, isTest) {
    super(firstHopOptions(options), ws, isTest)
    this.prompts = new InteractivePrompts(this)
  }

  async init (pageOwner) {
    const { initOptions } = this
    try {
      if (initOptions.x11 === true) await prepareX11(this)
      this.conn = await connectFirst(this)
      if (initOptions.connectionHoppings?.length) {
        await connectHops(this, initOptions.connectionHoppings)
      }
      if (this.isTest) {
        this.kill()
        return
      }
      this.sshRoute = sshRoute(this)
      if (initOptions.enableSsh !== false) {
        await this.startTunnels()
        await this.openShell()
        this.sharedTransport = {
          tabs: new Set([this]),
          connections: new Set([this.conn, ...(this.conns || [])]),
          dispose: this.proxyCommandDispose,
          peer: this.ws,
          pageOwner: typeof pageOwner === 'string' && pageOwner
        }
      }
      const previous = globalState.getSession(this.pid)
      if (previous instanceof TerminalSsh) previous.kill()
      globalState.setSession(this.pid, this)
      return this
    } catch (err) {
      this.kill()
      // Keep peer-supplied names out of the authentication retry decisions.
      if (err?.serverAlgorithms) err.message += `. Server offered: ${err.serverAlgorithms}`
      throw err
    }
  }

  ownsTransport (ws, pageOwner) {
    const transport = this.sharedTransport
    return !!(ws && transport && (ws === transport.peer ||
      (transport.pageOwner && transport.pageOwner === pageOwner)))
  }

  async openSharedShell (options, ws, pageOwner, token) {
    if (!this.ownsTransport(ws, pageOwner) || !this.shareToken || token !== this.shareToken ||
        options.enableSsh === false || !this.channel || this.channel.destroyed ||
        globalState.getSession(options.uid)) throw new Error('SSH shell unavailable')
    this.sharedTransport.peer = ws
    const tab = new TerminalSsh(options, ws)
    // Acquire before opening the channel: the source tab may close while the
    // server is deciding whether to accept another session.
    tab.sharedTransport = this.sharedTransport
    tab.sharedTransport.tabs.add(tab)
    tab.conn = this.conn
    tab.sshRoute = this.sshRoute
    tab.x11Cookie = this.x11Cookie
    tab.tunnelManager = this.tunnelManager
    try {
      await tab.openShell(options.readyTimeout > 0 ? Number(options.readyTimeout) : 15000)
      if (globalState.getSession(tab.pid)) throw new Error('SSH shell unavailable')
      globalState.setSession(tab.pid, tab)
      ws?.s({ action: 'ssh-tunnel-result', tabId: tab.pid, update: { sshTunnelResults: tab.tunnelManager.list() } })
      return tab
    } catch (err) {
      tab.kill()
      throw err
    }
  }

  async startTunnels () {
    this.tunnelManager = new SshTunnelManager(this.conn)
    for (const tunnel of this.initOptions.sshTunnels || []) {
      if (tunnel?.sshTunnel) await this.tunnelManager.add(tunnel, false)
    }
    const sshTunnelResults = this.tunnelManager.list()
    if (this.ws) {
      this.ws.s({
        update: { sshTunnelResults },
        action: 'ssh-tunnel-result',
        tabId: this.initOptions.srcTabId
      })
    } else {
      this.sshTunnelResults = sshTunnelResults
    }
  }

  async manageTunnel ({ command, tunnelId, tunnel }, ws, pageOwner) {
    if (!this.tunnelManager || !this.conn) throw new Error('SSH session disconnected')
    const transport = this.sharedTransport
    if (this.ownsTransport(ws, pageOwner)) transport.peer = ws
    if (command === 'add') {
      if (!tunnel || typeof tunnel.sshTunnel !== 'string') throw new Error('Invalid SSH tunnel')
      await this.tunnelManager.add(tunnel, true)
    } else if (command === 'start' || command === 'stop') {
      await this.tunnelManager.change(command, tunnelId)
    } else if (command === 'remove') {
      await this.tunnelManager.remove(tunnelId)
    } else if (command !== 'list') {
      throw new Error('Unknown tunnel command')
    }
    const sshTunnelResults = this.tunnelManager.list()
    if (command !== 'list' && transport) {
      for (const tab of transport.tabs) {
        if (tab !== this) transport.peer?.s({ action: 'ssh-tunnel-result', tabId: tab.pid, update: { sshTunnelResults } })
      }
    }
    return sshTunnelResults
  }

  shell (conn, window, options, timeout) {
    let timer
    return new Promise((resolve, reject) => {
      if (timeout) timer = setTimeout(() => reject(new Error('SSH shell request timed out')), timeout)
      conn.shell(window, options, (err, channel) => {
        if (err) reject(err)
        else resolve(channel)
      })
    }).finally(() => clearTimeout(timer))
  }

  async openShell (timeout) {
    this.sessionChannels = createSessionChannels(this.conn)
    const { client: conn } = this.sessionChannels
    const { initOptions } = this
    const window = pick(initOptions, ['rows', 'cols', 'term'])
    const options = {
      env: this.getEnv(),
      x11: initOptions.x11 === true ? { cookie: this.x11Cookie } : undefined
    }
    try {
      this.channel = await this.shell(conn, window, options, timeout)
    } catch (err) {
      // ssh2 rejects the entire shell when the server refuses agent forwarding.
      if (err.message !== 'Unable to request agent forwarding' || !conn.config?.allowAgentFwd) throw err
      conn.config.allowAgentFwd = false
      this.channel = await this.shell(conn, window, options, timeout)
    }
    this.setNoDelay(true)
  }

  resize (cols, rows) {
    this.channel?.setWindow(rows, cols)
  }

  get outputStreams () {
    return [this.channel, this.channel?.stderr]
  }

  on (event, cb) {
    if (!this.channel) {
      log.warn('Cannot attach SSH terminal listener without an open shell', this.pid, event)
      return
    }
    for (const stream of this.outputStreams) stream?.on(event, cb)
  }

  off (event, cb) {
    for (const stream of this.outputStreams) stream?.removeListener(event, cb)
  }

  write (data) {
    const encode = this.connectOptions?.encode || this.initOptions?.encode
    if (encode && !utf8Aliases.has(encode.toLowerCase()) && typeof data === 'string') {
      try {
        data = iconv.encode(data, encode)
      } catch (e) {
        log.warn('iconv encode failed, falling back to raw write:', e.message)
      }
    }
    this.channel?.write(data)
  }

  setNoDelay (noDelay = true) {
    try {
      this.conn?.setNoDelay?.(noDelay)
    } catch (e) {
      log.warn('failed to set ssh noDelay', e)
    }
  }

  trackFileSocket (ws) {
    this.fileSockets ??= new Set()
    if (this.fileSockets.has(ws)) return
    this.fileSockets.add(ws)
    ws.on('close', () => this.fileSockets.delete(ws))
  }

  kill () {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.attachTimer)
    for (const ws of this.fileSockets || []) ws.close()
    this.prompts.abort()
    this.sessionChannels?.close()
    delete this.channel
    const transport = this.sharedTransport
    transport?.tabs.delete(this)
    if (!transport?.tabs.size) {
      const connections = transport?.connections || new Set([this.conn, ...(this.conns || []), this.nextConn])
      for (const conn of connections) conn?.end()
      const dispose = transport ? transport.dispose : this.proxyCommandDispose
      dispose?.()
    }
    this.sharedTransport = null
    this.sessionLogger?.destroy()
    delete this.sessionLogger
    this._vtTerm?.dispose()
    delete this._vtTerm
    this.onEndConn()
    delete this.ws
    this.conn = null
    this.conns = null
    this.nextConn = null
    this.proxyCommandDispose = null
    this.initOptions = null
    this.connectOptions = null
  }
}

commonExtends(TerminalSsh)

export async function terminalSsh ({ shareFrom, ...options }, ws, pageOwner) {
  let term
  if (shareFrom === undefined) {
    term = await new TerminalSsh(options, ws).init(pageOwner)
  } else {
    const source = globalState.getSession(shareFrom?.pid)
    if (!(source instanceof TerminalSsh)) throw new Error('Source SSH connection unavailable')
    term = await source.openSharedShell(options, ws, pageOwner, shareFrom?.token)
  }
  if (ws && term.sharedTransport) {
    term.shareToken = randomUUID()
    // A tab can go away between its create request and its terminal WebSocket.
    term.attachTimer = setTimeout(() => term.kill(), 120000).unref()
  }
  return term
}

export const testConnectionSsh = async (options, ws) => {
  try {
    await new TerminalSsh(options, ws, true).init()
    return true
  } catch (err) {
    if (err?.code === 'ERR_SSH_ALGORITHMS') throw err
    log.error('test ssh error', err)
    return false
  }
}

export { terminalSsh as terminal, testConnectionSsh as testConnection }
