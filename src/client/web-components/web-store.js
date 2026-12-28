/**
 * central state store powered by manate - https://github.com/tylerlong/manate
 */

import { manage } from 'manate'
import initState from '../electerm-react/store/init-state'
import { StateStore } from '../electerm-react/store/store'
import loginExtend from './store-login'
import { loadWebLanguage } from './detect-language.js'
import langs from '@electerm/electerm-locales/locale-index.json'

// Vite serves dictionaries as separate chunks, including with a static index.
// Exclude index.mjs, which imports every language.
const locales = import.meta.glob('/node_modules/@electerm/electerm-locales/dist/esm/*_*.mjs', { import: 'default' })

class Store extends StateStore {
  constructor () {
    super()
    Object.assign(
      this,
      initState,
      {
        logined: false,
        authChecked: false,
        hasLoginForm: undefined,
        settingsLinks: [],
        fetchingUser: false,
        logining: false,
        activeLanguage: '',
        height: window.innerHeight,
        _config: {}
      }
    )
  }

  async initApp () {
    await super.initApp()
    window.et.langs = langs
    await this.loadLanguage()
    window.initLanguage = this.activeLanguage
  }

  setConfig (conf, version) {
    super.setConfig(conf, version)
    if (this.activeLanguage && Object.hasOwn(conf, 'language') && this.activeLanguage !== this._config.language) {
      this.loadLanguage().catch(this.onError)
    }
  }

  loadLanguage () {
    return loadWebLanguage(this, langs, lang =>
      locales[`/node_modules/@electerm/electerm-locales/dist/esm/${lang}.mjs`]()
    )
  }
}

loginExtend(Store)

const store = manage(new Store())

window.store = store
store.initMcpHandler()
export default store
