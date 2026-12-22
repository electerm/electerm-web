// build html
/**
 * build common files with react module in it
 *
 * Generates a static dist/index.html from the pug template, injecting the
 * same data the runtime server (src/app/lib/view.js) provides to the client.
 * Mirrors upstream electerm's build/bin/pug.js, ported to ESM for this project.
 */
import fs from 'fs'
import pug from 'pug'
import { resolve } from 'path'
import fsFunctions from '../../src/app/common/fs-functions.js'
import { readRendererAssets } from '../../src/app/lib/renderer-assets.js'

const pack = JSON.parse(
  fs.readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')
)

const entryPug = resolve(
  import.meta.dirname,
  '../../src/app/views/index.pug'
)
const targetFilePath = resolve(
  import.meta.dirname,
  '../../dist/index.html'
)
const pugContent = fs.readFileSync(entryPug, 'utf-8')
const defaultAIPreset = {
  baseURLAI: 'https://ai.electerm.org/api/ai',
  apiPathAI: '/chat/completions',
  requiresApiKey: true,
  modelAI: 'free',
  authHeaderNameAI: 'Authorization: Bearer',
  id: 'ai.electerm.org',
  nameAI: 'ai.electerm.org'
}

const data = {
  packInfo: pack,
  fsFunctions,
  authEnabled: !!process.env.ENABLE_AUTH,
  disableUpgradeCheck: true,
  version: pack.version,
  siteName: pack.name,
  isDev: false,
  isWebApp: true,
  cdn: '',
  // the template interpolates this; a static build always sits at the root
  basePath: '',
  defaultAIPreset
}
const htmlContent = pug.render(pugContent, {
  filename: entryPug,
  ...data,
  ...readRendererAssets(resolve(import.meta.dirname, '../..')),
  _global: data
})
fs.writeFileSync(targetFilePath, htmlContent, 'utf8')
