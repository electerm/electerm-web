import Fetch from '../electerm-react/common/fetch.jsx'
import { initWsCommon } from '../electerm-react/common/fetch-from-server.js'

export default Store => {
  Store.prototype.getConstants = async function () {
    const { store } = window
    store.fetchingUser = true
    const res = await Fetch.get(window.et.url('/api/get-constants'), null, {
      handleErr: err => {
        store.hasLoginForm = err.status === 401
          ? err.headers.get('X-Electerm-Login-Form') === '1'
          : undefined
        console.log(err)
      }
    })
    if (res) {
      const { settingsExtensions = [], ...constants } = res
      Object.assign(window.pre, constants)
      window.reqs.fs.constants = window.pre.fsConstants
      store.updateConfig(res.config)
      await initWsCommon()
      Object.assign(store, {
        settingsExtensions,
        logined: true,
        authChecked: true,
        fetchingUser: false,
        logining: false
      })
      return true
    } else {
      console.log('getConstants err')
      store.authChecked = true
      Object.assign(store, {
        settingsExtensions: [],
        authChecked: true,
        logined: false,
        fetchingUser: false
      })
      return false
    }
  }
  Store.prototype.login = async function (credentials) {
    const { store } = window
    store.logining = true
    try {
      const res = await window.fetch(window.et.url('/api/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typeof credentials === 'string' ? { password: credentials } : credentials)
      })
      if (res.status === 202) return await res.json()
      if (res.status === 401) return 'incorrectPassword'
      if (res.status === 429) return 'tooManyAttempts'
      if (!res.ok || !await store.getConstants()) return 'loginFailed'
      return ''
    } catch {
      return 'loginFailed'
    } finally {
      store.logining = false
      store.fetchingUser = false
      store.authChecked = true
    }
  }
}
