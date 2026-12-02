import logger from 'morgan'
import {
  viewPath,
  env,
  staticPaths,
  pack,
  isProd,
  cwd,
  isWin,
  isMac
} from './common.js'
import express from 'express'
import { createServer as createViteServer } from 'vite'
import conf from './conf.js'
import os from 'os'
import copy from 'json-deep-copy'
import proxy from 'express-http-proxy'
import fsFunctions from '../../src/app/common/fs-functions.js'
import { logDir } from '../../src/app/server/session-log.js'
import { getIconDir } from '../../src/app/lib/icon-download.js'
import { resolve } from 'path'
import fs from 'fs'
import { defaultUserName, basePath } from '../../src/app/common/runtime-constants.js'
import { stripBasePath, bp } from '../../src/app/server/base-path.js'
import { migrationNotice } from '../../src/app/lib/fancy-console.js'

const devPort = env.DEV_PORT || 5570
const devHost = env.DEV_HOST || '127.0.0.1'
// Absolute, unix-style path of the repo-root temp dir. chokidar matches ignored
// entries against unix-normalized paths, so this stays correct on Windows too.
const tempDir = resolve(cwd, 'temp').replace(/\\/g, '/')
const port = env.PORT || 5572
const host = env.HOST || '127.0.0.1'
const h = ''
const tar = `http://${host}:${port}`
const defaultAIPreset = {
  baseURLAI: 'https://ai.electerm.org/api/ai',
  apiPathAI: '/chat/completions',
  requiresApiKey: true,
  modelAI: 'free',
  authHeaderNameAI: 'Authorization: Bearer',
  id: 'ai.electerm.org',
  nameAI: 'ai.electerm.org'
}
const base = {
  version: pack.version,
  isDev: !isProd,
  siteName: pack.name,
  defaultAIPreset,
  isWin,
  isMac,
  fsFunctions,
  packInfo: pack,
  home: os.homedir(),
  server: h,
  // The app server this dev server proxies /api to. The browser cannot derive
  // it from the page url (different port), and it has to open sockets against
  // the app directly — vite proxies http only.
  serverPort: port,
  cdn: h + basePath,
  basePath,
  isWebApp: true,
  // same as src/app/lib/view.js: the browser reads a downloaded bookmark icon
  // over http instead of inlining the file
  iconServePath: bp('/api/icon/'),
  iconDir: getIconDir(),
  sessionLogPath: logDir,
  captchaType: process.env.CAPTCHA_TYPE || 'none',
  authEnabled: !!process.env.ENABLE_AUTH
}
let needMigrate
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
  return import('node-pty')
    .then(() => true)
    .catch(() => false)
}

async function handleIndex (req, res) {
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
  const data = {
    ...base,
    hasNodePty,
    needMigrate
  }
  const view = 'index'
  res.render(view, {
    ...data,
    _global: copy(data)
  })
}

function redirect (req, res) {
  const {
    name
  } = req.params
  const mapper = {
    electerm: '/src/client/entry-web/electerm.jsx',
    worker: '/src/client/entry-web/worker.js'
  }
  res.redirect(mapper[name])
}

async function createServer () {
  const app = express()

  // Create Vite server in middleware mode and configure the app type as
  // 'custom', disabling Vite's own HTML serving logic so parent server
  // can take control
  const vite = await createViteServer({
    ...conf,
    server: {
      middlewareMode: true,
      hmr: false,
      // Only <repo root>/temp: generated build/release scratch files, not
      // modules. Anchored to the absolute path so temp dirs elsewhere stay
      // watched. Vite appends these to its own ignored list.
      watch: {
        ignored: [tempDir, `${tempDir}/**`]
      }
    },
    appType: 'custom'
  })
  // optional BASE_PATH sub-path: the page below emits prefixed asset urls, and
  // vite itself only serves at the root, so the prefix has to come off before
  // anything else looks at req.url (same middleware as src/app/server/server.js)
  app.use(stripBasePath())
  app.use(
    logger('dev')
  )
  app.use(express.json())
  app.use(express.urlencoded({
    extended: true
  }))
  staticPaths.forEach(({ path, dir }) => {
    app.use(
      path,
      express.static(dir, { maxAge: '170d' })
    )
  })

  app.set('views', viewPath)
  app.set('view engine', 'pug')

  // Use vite's connect instance as middleware. If you use your own
  // express router (express.Router()), you should use router.use
  app.use(vite.middlewares)
  app.get(['/', '/index.html'], handleIndex)
  app.get('/:dir/:name.:ext', redirect)
  app.listen(devPort, devHost, () => {
    console.log('cwd:', cwd)
    console.log(`server started at ${h || `http://${devHost}:${devPort}`}`)
  })
  app.use(
    ['/api/login', '/api/login-captcha', '/api/logout'],
    proxy(tar, {
      preserveHostHdr: true,
      proxyReqPathResolver: function (req) {
        return req.originalUrl
      }
    })
  )
  app.use(
    '/api/get-constants',
    proxy(tar, {
      proxyReqPathResolver: function (req) {
        return req.originalUrl
      }
    })
  )
  app.use(
    '/api/download',
    proxy(tar, {
      proxyReqPathResolver: function (req) {
        return req.originalUrl
      }
    })
  )
  // a bookmark icon downloaded into <data dir>/icons, see
  // src/app/routes/icon.js; an <img> asks for it without a token
  app.use(
    '/api/icon',
    proxy(tar, {
      proxyReqPathResolver: function (req) {
        return req.originalUrl
      }
    })
  )
  app.use(
    '/api/upload',
    proxy(tar, {
      preserveHostHdr: true,
      proxyReqPathResolver: function (req) {
        return '/api/upload'
      }
    })
  )
  // A custom widget's own <iframe> document: the ui html, its assets and the
  // injected bridge (src/app/routes/widget-ui.js). It is the one api path whose
  // sub-paths matter and that no client code fetches with a token, so a widget
  // panel in dev is a 404 unless the whole subtree is forwarded.
  app.use(
    '/api/widget-ui',
    proxy(tar, {
      proxyReqPathResolver: function (req) {
        return req.originalUrl
      }
    })
  )
}

createServer()
