import message from '../electerm-react/components/common/message.jsx'
import { downloads } from './native-download.ts'

type SaveOptions = {
  filename: string
  base64Data: string
  contentType: string
  android?: { saveDirectory: 'downloads' }
}
export interface DownloadPlatform {
  id: 'ios' | 'android' | 'harmony'
  // Resolve the module, never the Capacitor proxy itself. Awaiting the
  // proxy would call a native method named "then".
  loadFileSharer?(): Promise<{ FileSharer: { save(options: SaveOptions): Promise<{ uri?: string }> } }>
}
type SaveResult = { location?: string, name?: string }
const nativeCalls = new Map<string, {
  resolve(result: SaveResult): void
  reject(err: Error): void
  timer: number
}>()
let sequence = 0
const destination = downloads.id === 'ios' ? 'Files' : 'Downloads'

function nativeBridge () {
  try {
    const bridge = downloads.id === 'harmony' ? window.harmonyNative : window.ElectermNative
    if (typeof bridge?.getVersion === 'function') return bridge
  } catch { /* A bridge may be unavailable while a WebView navigates. */ }
  return undefined
}

function errorText (err: unknown) {
  return err instanceof Error ? err.message : String(err)
}

window.__etNativeSaveResult = (id, ok, data, error) => {
  const pending = nativeCalls.get(id)
  if (!pending) return
  nativeCalls.delete(id)
  window.clearTimeout(pending.timer)
  if (!ok) return pending.reject(new Error(error || 'native save failed'))
  let result: SaveResult = {}
  try { result = JSON.parse(data) || {} } catch {}
  pending.resolve(result)
}

function nativeSave (send: (id: string) => void) {
  const id = 'et-' + (++sequence) + '-' + Date.now()
  return new Promise<SaveResult>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      nativeCalls.delete(id)
      reject(new Error('native save timed out'))
    }, 10 * 60 * 1000)
    nativeCalls.set(id, { resolve, reject, timer })
    try {
      send(id)
    } catch (err) {
      nativeCalls.delete(id)
      window.clearTimeout(timer)
      reject(err)
    }
  })
}

function basenameOf (p: string) {
  if (!p) return 'download'
  const parts = String(p).split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : 'download'
}

function parseDispositionFilename (header: string | null, fallback: string) {
  if (header) {
    // RFC 5987 first: filename*=UTF-8''...
    const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
    if (star && star[1]) {
      try {
        const decoded = decodeURIComponent(star[1].replace(/"/g, ''))
        if (decoded) return decoded
      } catch (e) {
        // fall through to plain filename
      }
    }
    const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(header)
    const name = plain && (plain[1] || plain[2])
    if (name) {
      try {
        return decodeURIComponent(name.trim())
      } catch (e) {
        return name.trim()
      }
    }
  }
  return fallback
}

function guessContentType (filename: string, headerType?: string) {
  if (headerType && headerType !== 'application/octet-stream') return headerType
  const ext = String(filename).split('.').pop()?.toLowerCase()
  if (ext === 'gz' || ext === 'tgz') return 'application/gzip'
  if (ext === 'zip') return 'application/zip'
  if (ext === 'pdf') return 'application/pdf'
  if (ext === 'txt' || ext === 'log' || ext === 'md') return 'text/plain'
  if (ext === 'json') return 'application/json'
  if (ext === 'png') return 'image/png'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  return 'application/octet-stream'
}

// btoa() on the whole string at once blows the stack for large files,
// convert in 32k chunks.
function uint8ToBase64 (u8: Uint8Array) {
  let out = ''
  const chunk = 0x8000
  for (let i = 0; i < u8.length; i += chunk) {
    out += String.fromCharCode(...u8.subarray(i, i + chunk))
  }
  return btoa(out)
}

function absoluteUrl (u: string) {
  try {
    return new URL(u, window.location.href).href
  } catch (e) {
    return u
  }
}

function hasIOSBridge () {
  try {
    return !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ElectermNative)
  } catch (e) {
    return false
  }
}

function isNativePlatform () {
  try {
    if (nativeBridge() || hasIOSBridge() || window.androidBridge) return true
    const cap = window.Capacitor
    if (cap?.isNativePlatform) return cap.isNativePlatform()
    if (cap?.getPlatform) return cap.getPlatform() !== 'web'
    return !!cap?.isNative
  } catch {
    return false
  }
}

function hasFileSharer () {
  try {
    return !!window.Capacitor?.PluginHeaders?.some(h => h?.name === 'FileSharer')
  } catch {
    return false
  }
}

async function fileSharer () {
  try { return await downloads.loadFileSharer?.() } catch { return undefined }
}

export async function canSaveNative () {
  if (nativeBridge()) return true
  return isNativePlatform() && hasFileSharer() && !!(await fileSharer())?.FileSharer
}

function webView () {
  const ua = window.navigator?.userAgent || ''
  const isArkWeb = /HarmonyOS|ArkWeb/i.test(ua)
  return {
    isArkWeb,
    isAndroidWebView: isArkWeb || /; wv\)/.test(ua),
    isIOSWebView: /iPhone|iPad|iPod/.test(ua) && /AppleWebKit/.test(ua)
  }
}

// Version probes can synchronously cross the native bridge. Only run on demand.
export async function downloadDiag () {
  const native = nativeBridge()
  let nativeVersion, capacitorPlatform
  try { nativeVersion = native?.getVersion() } catch (err) { nativeVersion = errorText(err) }
  try { capacitorPlatform = window.Capacitor?.getPlatform?.() } catch (err) { capacitorPlatform = errorText(err) }
  const info = {
    ...webView(),
    userAgent: window.navigator?.userAgent || '',
    isNativePlatform: isNativePlatform(),
    hasIOSBridge: hasIOSBridge(),
    hasAndroidBridge: !!window.androidBridge,
    hasCapacitor: !!window.Capacitor,
    capacitorPlatform,
    hasNativeFileSharerHeader: hasFileSharer(),
    fileSharerModuleLoaded: !!(await fileSharer())?.FileSharer,
    ...(downloads.id === 'harmony'
      ? { hasHarmonyNative: !!native, harmonyNativeVersion: nativeVersion }
      : { hasElectermNative: !!native, electermNativeVersion: nativeVersion })
  }
  console.log('[electerm] downloadDiag', info)
  return info
}

async function saveBytes (filename: string, bytes: Uint8Array, contentType: string) {
  const native = nativeBridge()
  const base64Data = uint8ToBase64(bytes)
  if (native) {
    const saved = await nativeSave(id => native.saveBase64(filename, base64Data, contentType, id))
    return saved.location
  }
  const plugin = await fileSharer()
  if (!plugin) throw new Error('native file saver unavailable')
  const options: SaveOptions = { filename, base64Data, contentType }
  if (downloads.id === 'android') options.android = { saveDirectory: 'downloads' }
  return (await plugin.FileSharer.save(options)).uri
}

export async function saveBlobNative (filename: string, blob: Blob, contentType?: string) {
  return saveBytes(filename, new Uint8Array(await blob.arrayBuffer()), contentType || blob.type || guessContentType(filename))
}

export function saveTextNative (filename: string, text: string) {
  return saveBytes(filename, new TextEncoder().encode(text || ''), 'text/plain')
}

export async function downloadPathFromServer (serverPath: string) {
  const fallback = basenameOf(serverPath)
  const url = '/api/download?path=' + encodeURIComponent(serverPath)
  try {
    const native = nativeBridge()
    if (native) {
      // Native streaming avoids buffering a whole file in the WebView.
      const saved = await nativeSave(id => native.saveUrl(absoluteUrl(url), fallback, id))
      const name = saved.name || fallback
      message.success('Saved to ' + destination + ': ' + name)
      return saved.location || name
    }
    const response = await window.api.fetch(url)
    if (!response.ok) throw new Error('Download failed: HTTP ' + response.status)
    const type = response.headers.get('content-type')
    let filename = parseDispositionFilename(response.headers.get('content-disposition'), fallback)
    if (filename === fallback && type === 'application/gzip' && !/\.tar\.gz$/i.test(filename)) filename += '.tar.gz'
    const blob = await response.blob()
    if (await canSaveNative()) {
      const uri = await saveBlobNative(filename, blob, type || undefined)
      message.success('Saved to ' + destination + ': ' + filename + (uri ? ' (' + uri + ')' : ''))
      return uri
    }
    // The browser fallback is a silent no-op in mobile WebViews.
    const flags = webView()
    if (flags.isAndroidWebView || flags.isIOSWebView || isNativePlatform()) {
      throw new Error('Native file saver unavailable. Check ' + destination + ' and retry.')
    }
    const anchor = document.createElement('a')
    anchor.href = URL.createObjectURL(blob)
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 5000)
  } catch (err) {
    message.error('Save failed: ' + errorText(err))
  }
  return undefined
}

export function installDownloadFromBrowserHook () {
  Object.assign(window.et, { downloadFromBrowser: downloadPathFromServer, saveBlobNative, saveTextNative, downloadDiag, canSaveNative })
  if (downloads.id === 'harmony' && window.et.isDev) downloadDiag().catch(console.warn)
}
