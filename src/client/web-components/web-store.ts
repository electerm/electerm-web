import { manage } from '@electerm/manate'
import { mobileBreakpoint } from '../electerm-react/common/constants'
import { StateStore } from '../electerm-react/store/store'
import { initWsCommon } from '../electerm-react/common/fetch-from-server.js'
import { loadWebLanguage } from './detect-language.ts'
import langs from '@electerm/electerm-locales/locale-index.json'

// Exclude index.mjs, which imports every language.
const locales = import.meta.glob<WebLocale>('/node_modules/@electerm/electerm-locales/dist/esm/*_*.mjs', { import: 'default' })

interface Constants {
  config: WebConfig
  fsConstants: Record<string, number>
  settingsLinks?: SettingsLink[]
}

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

  async getConstants () {
    this.fetchingUser = true
    try {
      const response = await window.fetch(window.et.url('/api/get-constants'))
      if (!response.ok) {
        this.hasLoginForm = response.status === 401
          ? response.headers.get('X-Electerm-Login-Form') === '1'
          : undefined
        return false
      }
      const { settingsLinks = [], ...constants }: Constants = await response.json()
      // Runtime paths are absolute on the server. Keep the browser asset
      // base supplied by the page, including its CDN or reverse proxy prefix.
      Object.assign(window.pre, constants, { extIconPath: window.et.extIconPath })
      window.reqs.fs.constants = constants.fsConstants
      this.updateConfig(constants.config)
      await initWsCommon()
      this.settingsLinks = settingsLinks
      this.logined = true
      return true
    } catch (error) {
      console.error('Could not load web app settings', error)
      return false
    } finally {
      this.fetchingUser = false
      this.authChecked = true
    }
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

  storeAssign (updates: Record<string, unknown>) {
    // CSS zoom changes the layout viewport but leaves window.innerWidth and
    // innerHeight in unscaled pixels. Convert the renderer's resize snapshot.
    if ('innerWidth' in updates && 'height' in updates && 'isMobile' in updates) {
      const factor = window.api.getZoomFactor()
      const innerWidth = Math.round(window.innerWidth / factor)
      updates = { ...updates, innerWidth, height: Math.round(window.innerHeight / factor), isMobile: innerWidth <= mobileBreakpoint }
    }
    super.storeAssign(updates)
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
