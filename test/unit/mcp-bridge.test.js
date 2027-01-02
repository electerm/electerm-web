import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import globalState from '../../src/app/server/global-state.js'
import { ElectermMCPServer } from '../../src/app/widgets/widget-mcp-server.js'
import { webLaunch } from '../../src/client/web-components/web-launch.ts'
import dangerousFields from '../../src/app/common/dangerous-session-fields.js'
import { DANGEROUS_SESSION_FIELDS, parseQuickConnect } from '../../src/client/electerm-react/common/parse-quick-connect.js'

test('MCP and Quick Connect exclude watchers and X11 from untrusted sessions', () => {
  assert.ok(dangerousFields.includes('watchers'))
  assert.ok(dangerousFields.includes('x11'))
  assert.deepEqual(dangerousFields, DANGEROUS_SESSION_FIELDS)
  const opts = { x11: true, connectionHoppings: [{ host: 'jump', x11: true }] }
  const parsed = parseQuickConnect('ssh://host?opts=' + encodeURIComponent(JSON.stringify(opts)))
  assert.equal(parsed.x11, undefined)
  assert.deepEqual(parsed.connectionHoppings, [{ host: 'jump' }])
})

function connectPage (t) {
  const ws = new EventEmitter()
  ws.readyState = 1
  ws.send = message => { ws.request = JSON.parse(message) }
  globalState.addCommonWs(ws)
  t.after(() => ws.emit('close'))
  return ws
}

test('MCP calls follow connected pages and in-flight replies stay with their sender', async t => {
  const server = new ElectermMCPServer({ host: '127.0.0.1', port: 0 })
  await server.start()
  t.after(() => server.stop())

  const listTabs = () => server.sendToRenderer('tool-call', { toolName: 'list_tabs' }, 500)
  await assert.rejects(listTabs(), /No Electerm page connected/)

  const first = connectPage(t)
  const beforeRefresh = listTabs()
  const next = connectPage(t)
  const afterRefresh = listTabs()

  // Both pages can be live briefly during navigation. Only the page that
  // received a request can answer it, even if a newer page has connected.
  const oldReply = { requestId: first.request.requestId, result: ['first tab'] }
  globalState.emit('mcp-response', next, { ...oldReply, result: ['wrong tab'] })
  globalState.emit('mcp-response', next, { requestId: next.request.requestId, result: ['new tab'] })
  globalState.emit('mcp-response', first, oldReply)
  assert.deepEqual(await afterRefresh, ['new tab'])
  assert.deepEqual(await beforeRefresh, ['first tab'])

  const interrupted = listTabs()
  next.emit('close')
  await assert.rejects(interrupted, /page disconnected/)
  assert.equal(globalState.getCommonWs(), first)
  first.emit('close')
  await assert.rejects(listTabs(), /No Electerm page connected/)
})

test('Zmodem validates the prepared command and stays on its original browser page', async t => {
  const server = new ElectermMCPServer({ commandWhitelist: '^sz ', autoConfirmTransfers: true })
  const page = connectPage(t)
  const reply = result => server.onMcpResponse(page, { requestId: page.request.requestId, result })
  const denied = server.runZmodem('upload', { files: ['one'] })
  reply({ tabId: 'a', command: 'rz' })
  assert.equal((await denied).isError, true)
  assert.equal(page.request.data.toolName, 'prepare_zmodem')

  const args = { remoteFiles: ['two words'], saveFolder: '/downloads' }
  const download = server.runZmodem('download', args)
  assert.deepEqual(page.request.data.args, { ...args, direction: 'download' })
  const second = connectPage(t)
  const command = "sz 'two words'"
  reply({ tabId: 'b', command })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(second.request, undefined)
  const { toolName, args: approved, transferPolicy } = page.request.data
  assert.equal(toolName, 'zmodem_download')
  assert.deepEqual(approved, { ...args, tabId: 'b' })
  assert.equal(transferPolicy.approvedCommand, command)
  assert.ok(transferPolicy.expiresAt > Date.now())
  assert.equal(transferPolicy.strict, true)
  assert.equal(transferPolicy.autoConfirm, true)
  reply({ success: true })
  assert.deepEqual(JSON.parse((await download).content[0].text), { success: true })
})

test('the MCP widget advertises its listening URL and closes an active SSE stream', { timeout: 5000 }, async t => {
  const server = new ElectermMCPServer({ host: '::1', port: 0, apiKey: 'fixture' })
  let result
  try {
    result = await server.start()
  } catch (err) {
    if (!['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(err.code)) throw err
    return t.skip('IPv6 loopback unavailable')
  }
  const abort = new AbortController()
  t.after(async () => {
    abort.abort()
    if (server.httpServer) await server.stop()
  })
  const { url } = result.serverInfo
  assert.equal(new URL(url).hostname, '[::1]')
  const init = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
  })
  assert.equal(init.status, 200)
  await init.json()
  const response = await fetch(url, {
    headers: { 'mcp-session-id': init.headers.get('mcp-session-id') },
    signal: abort.signal
  })
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  const [body] = await Promise.all([response.text(), server.stop()])
  assert.match(body, /: ping/)
})

test('background tasks keep their originating browser page and terminal', { timeout: 5000 }, async t => {
  const server = new ElectermMCPServer({ host: '127.0.0.1', port: 0, enableTasks: true })
  await server.start()
  t.after(() => server.stop())
  const page = connectPage(t)
  const reply = result => server.onMcpResponse(page, { requestId: page.request.requestId, result })
  const execute = server.mcpServer.tools.get('execute_electerm_command')
  const started = execute.handler({ command: 'pwd', wait: false }, { clientSupportsTasks: true })
  assert.equal(page.request.data.toolName, 'run_background_command')
  const next = connectPage(t)
  reply({ taskId: 'bg', tabId: 'original' })
  const { task } = await started
  const status = server.taskManager.get(task.taskId)
  assert.equal(next.request, undefined)
  assert.deepEqual(page.request.data, {
    toolName: 'get_background_task_status', args: { taskId: 'bg', tabId: 'original' }
  })
  reply({ status: 'running' })
  await status
  const cancel = server.taskManager.cancel(task.taskId)
  assert.equal(page.request.data.toolName, 'cancel_background_task')
  assert.equal(next.request, undefined)
  reply({})
  await cancel
})

test('browser launch links filter nested session options and inbound SSH tunnels', () => {
  const opts = {
    host: 'destination',
    agentForward: true,
    connectionHoppings: [{ host: 'jump', agentForward: true, proxyCommand: 'ignored' }],
    sshTunnels: [{ sshTunnel: 'dynamicForward' }, { sshTunnel: 'remoteDynamicForward' }]
  }
  const options = { opts: JSON.stringify(opts), setEnv: 'KEY=value', title: 'demo' }
  const launch = webLaunch('?' + new URLSearchParams({ init: JSON.stringify({ options }) }))
  assert.equal(launch.options.setEnv, undefined)
  assert.equal(launch.options.title, 'demo')
  assert.deepEqual(JSON.parse(launch.options.opts), {
    host: 'destination',
    connectionHoppings: [{ host: 'jump' }],
    sshTunnels: [{ sshTunnel: 'dynamicForward' }]
  })
  assert.equal(webLaunch('?init=oops'), null)
})
