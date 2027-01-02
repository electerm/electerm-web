interface Constants {
  config: WebConfig
  fsConstants: Record<string, number>
  extIconPath: string
  settingsLinks?: SettingsLink[]
}

type SessionStore = Pick<WebStore, 'authChecked' | 'fetchingUser' | 'hasLoginForm' | 'logined' | 'settingsLinks' | 'updateConfig'>

export async function loadWebSession (store: SessionStore, initWsCommon: () => Promise<void>) {
  store.fetchingUser = true
  try {
    const response = await window.fetch(window.et.url('/api/get-constants'))
    if (!response.ok) {
      store.hasLoginForm = response.status === 401
        ? response.headers.get('X-Electerm-Login-Form') === '1'
        : undefined
      return false
    }
    // HTTP authentication succeeded. If the socket fails, offer a retry
    // using the existing session, including after a multi-step login.
    store.hasLoginForm = undefined
    const { settingsLinks = [], ...constants }: Constants = await response.json()
    // Dynamic pages include the CDN or reverse proxy prefix. Static HTML
    // gets the icon path from the server after login.
    Object.assign(window.pre, constants, { extIconPath: window.et.extIconPath ?? constants.extIconPath })
    window.reqs.fs.constants = constants.fsConstants
    store.updateConfig(constants.config)
    await initWsCommon()
    // The renderer settles a failed connection without rejecting.
    if (!window.et.wsOpened) return false
    store.settingsLinks = settingsLinks
    store.logined = true
    return true
  } catch (error) {
    console.error('Could not load web app settings', error)
    return false
  } finally {
    store.fetchingUser = false
    store.authChecked = true
  }
}
