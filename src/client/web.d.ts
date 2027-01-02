type WebStore = import('./web-components/web-store').Store
type WebConfig = { language?: string } & Record<string, unknown>
type WebLocale = { lang: Record<string, string> }
type Language = { id: string, match: string }
type SettingsLink = { id: string, title: string | Record<string, string>, path: string }
type DialogFile = { name: string, isDirectory: boolean }
type DialogOptions = {
  title?: string
  properties?: string[]
  defaultPath?: string
  noBrowserTransfer?: boolean
  filename?: string
  content?: string
}
type SocketListener = (event: { data: unknown }) => void
interface CommonSocket {
  cb?: SocketListener
  addEventListener(type?: string, cb?: SocketListener): void
  removeEventListener(type: string, cb: SocketListener): void
  s(message: object): void
}
interface Window {
  store: WebStore
  worker: Worker
  log: Console
  api: typeof import('./web-components/web-api').api
  pre: typeof import('./web-components/web-pre').pre & {
    osInfoData?: { k: string, v: string }[]
    home?: string
  }
  fs: import('./web-components/web-pre').FileSystem
  reqs: typeof import('./web-components/web-pre').reqs
  require: typeof import('./web-components/web-pre').webRequire
  wsFetch<T = unknown>(message: {action: 'fs' | 'runSync', func: string, args: unknown[]}): Promise<T>
  initLanguage: string
  langMap?: Record<string, WebLocale>
  getLang(lang?: string): WebLocale['lang'] | undefined
  translate(text: string): string
  capitalizeFirstLetter(text: string): string
  et: {
    version: string
    basePath?: string
    cdn: string
    serverPort?: number | string
    isDev: boolean
    isWin: boolean
    hasNodePty: boolean
    authEnabled: boolean
    extIconPath?: string
    iconDir?: string
    iconServePath?: string
    home?: string
    clipboard?: string
    initTime?: number
    langs: Language[]
    startupTheme?: Record<string, string>
    wsOpened: boolean
    commonWs?: CommonSocket
    url(path: string): string
    buildWsUrl(host: string, port: number | string | undefined, token: string | null, id: string, type?: string, extra?: string): string
    showErrorMessage(text: string): void
    canSaveNative?(): Promise<boolean>
    saveBlobNative?(filename: string, content: Blob): Promise<string | void>
    saveTextNative?(filename: string, content: string): Promise<string | void>
    downloadDiag?(): Promise<{ isAndroidWebView: boolean, isNativePlatform: boolean }>
  }
}

declare module '*/app/common/dangerous-session-fields.js' {
  const deniedFields: readonly string[]
  export default deniedFields
}
