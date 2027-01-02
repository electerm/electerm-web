import express from 'express'
import { createBrowserAuth } from '../lib/browser-auth.js'
import pug from 'pug'
import { wsRoutes } from '../routes/ws.js'
import { httpRoutes } from '../routes/http.js'
import { getConf } from '../lib/conf.js'
import { applyExtensions, getLoginExtension, getSettingsLinks } from '../lib/extensions.js'
import morgan from 'morgan'
import {
  basePath,
  isDev,
  cwd
} from '../common/runtime-constants.js'
import { stripBasePath } from './base-path.js'
import { resolve } from 'path'
import log from '../common/log.js'
import { applySystemCAsToGlobalAgent } from '../lib/system-ca.js'
import globalState from './global-state.js'
import { configure as configureCssBus } from '../widgets/css-bus.js'

export async function createApp () {
  const [loadedCount, config] = await Promise.all([applySystemCAsToGlobalAgent(), getConf()])
  if (loadedCount > 0) {
    log.info(`[TLS] loaded ${loadedCount} system CA certificate(s) into main process`)
  }

  const extensions = config.extensions || []
  const loginExtension = getLoginExtension(extensions)
  const auth = createBrowserAuth(process.env, basePath, { loginExtension })
  const settingsLinks = getSettingsLinks(extensions, process.env.ENABLE_AUTH)
  const app = express()
  // optional BASE_PATH sub-path, see ./base-path.js
  app.use(stripBasePath())
  // parse application/x-www-form-urlencoded
  app.use(express.urlencoded({ extended: true }))

  // parse application/json
  app.use(express.json())

  app.use(morgan(
    ':method :url :status :res[content-length] - :response-time ms'
  ))
  app.set('view engine', 'pug')
  // Register the engine explicitly. Without this Express lazily `require('pug')`
  // at render time, which a bundler cannot see — the string is only produced at
  // runtime, so "pug" is missing from the bundle and GET / hangs forever.
  app.engine('pug', pug.__express)
  app.set(
    'views',
    process.env.VIEW_FOLDER ||
    (
      !isDev
        ? resolve(cwd, 'dist/views')
        : resolve(cwd, 'src/app/views')
    )
  )
  app.set('x-powered-by', false)

  httpRoutes(app, auth, settingsLinks)
  wsRoutes(app, auth)
  // Widget stylesheets are applied in the renderer, so a widget's css has to
  // reach the browser: this is the web app's counterpart of the desktop
  // ipc broadcast (see ipc.js and client/common/widget-style-host.js). A tab
  // that loads while widgets are running asks getWidgetStyles instead.
  configureCssBus(payload => {
    const ws = globalState.getCommonWs()
    if (!ws || ws.readyState !== 1 || typeof ws.s !== 'function') {
      return
    }
    try {
      ws.s({ type: 'widget-css', ...payload })
    } catch (e) {
      log.error('widget css broadcast fails', e)
    }
  })
  await applyExtensions(app, auth.requireSession, extensions)
  return app
}
