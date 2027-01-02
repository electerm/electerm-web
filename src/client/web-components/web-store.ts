import { manage } from '@electerm/manate'
import { loadWebSession } from './web-session.ts'
import { resizeWebLayout } from './web-layout.ts'
import { StateStore } from '../electerm-react/store/store'
import { initWsCommon } from '../electerm-react/common/fetch-from-server.js'
import { loadWebLanguage } from './detect-language.ts'
import langs from '@electerm/electerm-locales/locale-index.json'

// Exclude index.mjs, which imports every language.
const locales = import.meta.glob<WebLocale>('/node_modules/@electerm/electerm-locales/dist/esm/*_*.mjs', { import: 'default' })

export type Credentials = string | Record<string, unknown>
export type LoginError = '' | 'incorrectPassword' | 'tooManyAttempts' | 'loginFailed'

export class Store extends StateStore {
  logined = false
  authChecked = false
  hasLoginForm?: boolean
  settingsLinks: SettingsLink[] = []
  fetchingUser = false
  logining = false
  activeLanguage = ''
  height = window.innerHeight

  getConstants () {
    return loadWebSession(this, initWsCommon)
  }

  async login (credentials: Credentials): Promise<LoginError | Record<string, unknown>> {
    this.logining = true
    try {
      const res = await window.fetch(window.et.url('/api/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typeof credentials === 'string' ? { password: credentials } : credentials)
      })
      if (res.status === 202) return await res.json()
      if (res.status === 401) return 'incorrectPassword'
      if (res.status === 429) return 'tooManyAttempts'
      if (!res.ok || !await this.getConstants()) return 'loginFailed'
      return ''
    } catch {
      return 'loginFailed'
    } finally {
      this.logining = false
    }
  }

  onResize () {
    resizeWebLayout()
  }

  async initApp () {
    await super.initApp()
    window.et.langs = langs
    await this.loadLanguage()
    window.initLanguage = this.activeLanguage
  }

  setConfig (conf: WebConfig, version?: number) {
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

const store = manage(new Store())
window.store = store
store.initMcpHandler()
export default store
