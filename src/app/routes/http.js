import express from 'express'
import { index } from '../lib/view.js'
import { getConstants } from '../lib/get-constants.js'
import { relative, resolve, sep } from 'path'
import {
  cwd,
  isDev
} from '../common/runtime-constants.js'
import { fileTransferRoutes } from './file-transfer.js'
import { mountWidgetAssets } from '../widgets/client-assets.js'
import { widgetUIRoutes } from './widget-ui.js'
import { iconRoutes } from './icon.js'
import { settingsExtensionRoutes } from './settings-extensions.js'

export function httpRoutes (app, auth, settingsExtensions) {
  app.get('/', index)
  app.post('/api/login', auth.login)
  if (auth.challenge) app.post('/api/login/challenge', auth.challenge)
  if (auth.clientFile) {
    app.get('/api/login/form', (req, res) => {
      res.set('Cache-Control', 'no-store').type('js').sendFile(auth.clientFile, { dotfiles: 'allow' })
    })
  }
  app.post('/api/logout', auth.logout)
  const settingsPages = Array.from(settingsExtensions.values(), ({ id, title }) => ({ id, title }))
  app.get('/api/get-constants', auth.requireSession, (req, res) => getConstants(req, res, settingsPages))
  settingsExtensionRoutes(app, auth.requireSession, settingsExtensions)
  fileTransferRoutes(app, auth.requireSession)
  // downloaded bookmark icons, `<data dir>/icons`; an <img> is the client, so
  // no token — see the notes in the file
  iconRoutes(app)
  // a widget's own <iframe> document and its assets; no token, see the file
  widgetUIRoutes(app)
  mountWidgetAssets(app, auth.requireSession)
  if (isDev) {
    app.use(express.static(
      resolve(cwd, 'node_modules')
    ))
    app.use(express.static(
      resolve(cwd, 'src/client/statics')
    ))
  } else {
    const assets = resolve(cwd, 'dist/assets')
    app.get(/^\/css\/_temp_[^/]*\.css$/, (req, res) => res.set('Cache-Control', 'no-store').type('css').send(''))
    app.use(express.static(assets, {
      setHeaders (res, file) {
        const name = relative(assets, file).split(sep).join('/')
        const hashed = /^(?:chunk|assets)\/[^/]+-[\w-]{8}\.\w+$/.test(name)
        res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-store')
      }
    }))
  }
}
