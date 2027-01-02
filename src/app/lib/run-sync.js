// Allowlisted functions exposed to the browser via the common socket.
import log from '../common/log.js'
import { dbAction as databaseAction } from './db.js'
import { withChatFiles } from './ai-chat-files.js'
import { tables } from '../db/common.js'
import { createLoadInitData } from './init-data.js'
import { encryptAsync, decryptAsync } from '../lib/enc.js'
import { saveUserConfig } from './user-config.js'
import { checkDbUpgrade, doUpgrade, ensureDbInit } from '../upgrade/index.js'
import { init } from './init.js'
import { showItemInFolder } from './show-item-in-folder.js'
import {
  listWidgets,
  listWidgetInstances,
  runningCss,
  widgetAssetInstances,
  runWidget,
  stopWidget,
  runWidgetFunc,
  callWidgetFunc,
  importWidget,
  importWidgetFromSource,
  importWidgetFromRegistry,
  deleteWidget
} from '../widgets/load-widget.js'
import globalState from './global-state.js'
import { watchFile, unwatchFile } from './watch-file.js'
import { getEnv } from './get-constants.js'

// The startup read is the renderer's first db call: a brand new db has to be
// seeded before the tables are read, or the store stays empty for the session
// (the upgrade module owns that rule, see ./init-data.js).
const { dbAction, saveAIChatImageTurn } = withChatFiles(databaseAction)
const loadInitData = createLoadInitData(dbAction, tables, ensureDbInit)

// The export names and module paths are fixed here, never supplied by a client.
function lazy (load, name) {
  return async (...args) => (await load())[name](...args)
}

const loadAI = () => import('./ai.js')
const globs = {
  AIchat: lazy(loadAI, 'AIchat'),
  AIchatWithTools: lazy(loadAI, 'AIchatWithTools'),
  AIlistModels: lazy(loadAI, 'AIlistModels'),
  getStreamContent: lazy(loadAI, 'getStreamContent'),
  stopStream: lazy(loadAI, 'stopStream'),
  abortAIRequest: lazy(loadAI, 'abortAIRequest'),
  encryptAsync,
  decryptAsync,
  showItemInFolder,
  dbAction,
  loadInitData,
  saveAIChatImageTurn,
  trustedRemoteServers: lazy(() => import('./remote-trust.js'), 'list'),
  forgetRemoteServer: async ({ server, fingerprint }) => (await import('./remote-trust.js')).change(server, fingerprint, true),
  lookup: lazy(() => import('./lookup.js'), 'default'),
  watchFile,
  unwatchFile,
  listSerialPorts: async () => (await import('./serial-port.js')).listSerialPorts(),
  checkDbUpgrade,
  doUpgrade,
  loadSshConfig: async () => (await import('./ssh-config.js')).loadSshConfig(),
  listItermThemes: lazy(() => import('./iterm-theme.js'), 'listItermThemes'),
  init,
  initCommandLine: () => Promise.resolve(0),
  getInitTime: () => {
    return globalState.get('initTime')
  },
  loadFontList: async () => (await import('./font-list.js')).loadFontList(),
  saveUserConfig,
  registerDeepLink: () => Promise.resolve(1),
  setWindowSize: () => Promise.resolve(1),
  getScreenSize: () => Promise.resolve({ width: 1920, height: 1080 }),
  checkMigrate: () => Promise.resolve(false),
  setBackgroundColor: () => {
    return Promise.resolve(1)
  },
  listWidgets,
  // the widgets panel mirrors this instead of remembering each run result, so a
  // reloaded renderer still knows what is running
  listWidgetInstances,
  // what a renderer that just loaded has to re-apply
  // (client/common/widget-style-host.js): the css of every running widget
  getWidgetStyles: runningCss,
  getWidgetAssetInstances: widgetAssetInstances,
  runWidget,
  stopWidget,
  runWidgetFunc,
  // user widgets: main-process functions their own UI calls, install and
  // uninstall of a widget folder
  callWidgetFunc,
  importWidget,
  importWidgetFromSource,
  importWidgetFromRegistry,
  deleteWidget,
  // macOS RDP with Control/Command swapped: on the desktop app a registered
  // app-menu accelerator would swallow Cmd+C/V/A/Z/X before the page sees the
  // keydown. A browser has no app menu, so there is nothing to disable here;
  // the stub exists so the renderer's call is not rejected as an unknown
  // function.
  setRdpSwapCtrlCmd: () => Promise.resolve(1),
  getPendingDeepLink: () => Promise.resolve(null),
  // the renderer asks for a .vv file handed to the OS during startup; only the
  // desktop app can receive one, so there is never anything pending here
  getPendingVvFile: () => Promise.resolve(null),
  // is a host reachable, asked before an rdp/vnc connect
  checkHost: lazy(() => import('./check-host.js'), 'checkHost'),
  getEnv: () => Promise.resolve(getEnv())
}

export function runSync (ws, msg) {
  const {
    id,
    func,
    args = []
  } = msg
  // Security: only dispatch to functions that are explicitly wired into
  // the globs object as own properties. Checking hasOwnProperty (instead of
  // a hand-maintained name list) means the allowlist can never drift from the
  // real exports, and it blocks prototype-chain pivots like 'constructor',
  // 'toString', '__proto__', 'hasOwnProperty' (CWE-863 / CWE-749).
  if (!Object.prototype.hasOwnProperty.call(globs, func) || typeof globs[func] !== 'function') {
    log.error('[security] blocked runSync call: ' + func)
    ws.s({
      error: {
        message: 'invalid function: ' + func,
        stack: ''
      },
      id
    })
    return
  }
  // Not every entry is async: importWidget/stopWidget return their result (or
  // throw) synchronously, the same way the desktop app's sync ipc channel does.
  // Going through a resolved promise first normalises both shapes, and keeps a
  // synchronous throw inside this handler instead of letting it escape into the
  // dispatcher and leave the renderer's promise unsettled forever.
  Promise.resolve()
    .then(() => {
      const handler = globs[func]
      if (handler === watchFile || handler === unwatchFile) return handler(args[0], ws)
      return handler(...args)
    })
    .then(data => {
      ws.s({
        data,
        id: msg.id
      })
    })
    .catch(err => {
      log.error(id, func, err.message)
      // An Error instance does not survive JSON: it serialises to {} and the
      // renderer then rejects with "Error: undefined". Send the fields the
      // client actually reads, like the invalid-function reply above.
      ws.s({
        error: {
          message: err && err.message ? err.message : String(err),
          stack: err && err.stack ? err.stack : ''
        },
        id
      })
    })
}
