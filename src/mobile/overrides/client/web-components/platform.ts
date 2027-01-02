import { installWindowChromeSync } from './window-chrome.ts'
import './native-init.ts'

export function initPlatform () {
  Object.assign(window.pre, { osInfoData: [], versions: {} })
  installWindowChromeSync()
}

// Rotation and keyboard events should not make a round trip to embedded Node.
export function runOnPlatform (run: typeof window.api.runGlobalAsync) {
  return (func: string, ...args: unknown[]) => {
    if (func === 'getScreenSize') {
      const { width, height } = window.screen
      return Promise.resolve({ width, height })
    }
    if (func === 'setWindowSize') return Promise.resolve(1)
    return run(func, ...args)
  }
}

// Some WebViews lack the async clipboard API or reject it outside a gesture.
export async function writeText (str: string) {
  try {
    await navigator.clipboard.writeText(str)
  } catch {
    if (!execCommandCopy(str)) window.et.showErrorMessage('Failed to copy text')
  }
}

function execCommandCopy (str: string) {
  const textarea = document.createElement('textarea')
  textarea.value = str
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  // For iOS Safari compatibility
  textarea.setSelectionRange(0, str.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch (e) {
    // ignore
  }
  document.body.removeChild(textarea)
  return ok
}
