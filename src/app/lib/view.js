/**
 * simple login with password only
 */

import {
  isDev,
  isMac,
  isWin,
  packInfo,
  home,
  extIconPath,
  defaultUserName,
  cwd,
  basePath
} from '../common/runtime-constants.js'
import { bp } from '../server/base-path.js'
import { migrationNotice } from './fancy-console.js'
import { readRendererAssets } from './renderer-assets.js'
import fsFunctions from '../common/fs-functions.js'
import { logDir } from '../server/session-log.js'
import { getLogDir } from '../widgets/instance-log.js'
import { getIconDir } from './icon-download.js'
import { resolve } from 'path'
import fs from 'fs'

const defaultAIPreset = {
  baseURLAI: 'https://ai.electerm.org/api/ai',
  apiPathAI: '/chat/completions',
  requiresApiKey: true,
  modelAI: 'free',
  authHeaderNameAI: 'Authorization: Bearer',
  id: 'ai.electerm.org',
  nameAI: 'ai.electerm.org'
}

let needMigrate
let assets

function buildServer () {
  return `http://${process.env.HOST}:${process.env.PORT}`
}

function checkNeedMigrate () {
  if (needMigrate !== undefined) {
    return needMigrate
  }

  const nedbPath = process.env.DB_PATH || resolve(cwd, 'data/nedb-database')
  const nedbUserPath = resolve(nedbPath, 'users', defaultUserName)

  // Check if nedb directory exists and has .nedb files
  if (fs.existsSync(nedbUserPath)) {
    const nedbFiles = fs.readdirSync(nedbUserPath).filter(file => file.endsWith('.nedb'))

    if (nedbFiles.length > 0) {
      needMigrate = true
      return needMigrate
    }
  }

  needMigrate = false
  return needMigrate
}

async function checkNodePty () {
  if (process.env.DISABLE_LOCAL_TERMINAL) {
    return false
  }
  return import('node-pty')
    .then(() => true)
    .catch(() => false)
}

export async function index (req, res) {
  const server = process.env.SERVER || (isDev ? buildServer() : '')
  // `SERVER`/`CDN` may point at another origin (a separate asset host), so the
  // sub-path only gets appended to the same-origin fallback: a CDN url already
  // names its own paths, and prefixing it would 404 every asset on it.
  const cdn = process.env.CDN || server + basePath
  const hasNodePty = await checkNodePty()
  const needMigrate = checkNeedMigrate()
  if (needMigrate) {
    migrationNotice(
      'electerm-web v3',
      'nedb',
      'sqlite',
      'electerm-data-tool --data-path "/path/to/data/nedb-database" export data.json'
    )
  }
  // eg: window.et.sysMenus = ['onNewSsh', 'bookmarks', 'openSetting', 'close']
  // available keys: onNewSsh, addTab, bookmarks, history, sessions, layout,
  // openAbout, openSetting, openDevTools, zoom, minimize, maximize, reload,
  // onCheckUpdate, restart, close
  const data = {
    isDev,
    serverPort: isDev ? process.env.PORT : undefined,
    isMac,
    isWin,
    packInfo,
    home,
    version: packInfo.version,
    siteName: packInfo.name,
    defaultAIPreset,
    fsFunctions,
    isWebApp: true,
    authEnabled: !!process.env.ENABLE_AUTH,
    disableUpgradeCheck: true,
    extIconPath: cdn + extIconPath,
    basePath,
    // where a bookmark icon downloaded into <data dir>/icons is served from
    // (routes/icon.js). The client holds an absolute path, and appends the file
    // name to this instead of reading the file and inlining it: a url is
    // cached by the browser and does not wait for the ws to connect.
    iconServePath: bp('/api/icon/'),
    // the folder those urls address. The client needs both to decide whether a
    // stored path has a url: the route takes a bare file name, so a path from
    // somewhere else (picked in the desktop app, synced in) has to keep going
    // through the fs bridge instead of turning into a 404.
    iconDir: getIconDir(),
    cdn,
    sessionLogPath: logDir,
    // where running widgets write their logs; the widget manager reads them
    // straight off disk (see widgets/instance-log.js).
    // Exposed as window.et.widgetLogPath, mirroring sessionLogPath above.
    widgetLogPath: getLogDir(),
    server,
    hasNodePty,
    needMigrate,
    sysMenus: [
      'onNewSsh',
      'addTab',
      'openSetting',
      'history',
      'bookmarks',
      'sessions',
      'layout',
      'openAbout',
      'zoom',
      'reload'
    ]
  }
  if (!isDev) assets ??= readRendererAssets(cwd)
  res.set('Cache-Control', 'no-store').render('index', {
    ...data,
    ...assets,
    _global: data
  })
}
