interface MobileSaveBridge {
  getVersion(): string
  saveUrl(url: string, filename: string, id: string): void
  saveBase64(filename: string, data: string, type: string, id: string): void
}
interface WindowChromeBridge {
  setWindowChrome(first: string, second: string): void
}
interface Window {
  ElectermNative?: MobileSaveBridge
  ElectermChrome?: WindowChromeBridge
  ElectermInstallSource?: { isPlayInstall(): boolean }
  harmonyNative?: MobileSaveBridge & WindowChromeBridge & { openExternal(url: string): void }
  __etNativeSaveResult(id: string, ok: boolean, data: string, error: string): void
  androidBridge?: unknown
  webkit?: { messageHandlers?: { ElectermNative?: unknown } }
  Capacitor?: {
    isNativePlatform?(): boolean
    getPlatform?(): string
    isNative?: boolean
    PluginHeaders?: { name: string }[]
  }
}
