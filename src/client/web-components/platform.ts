type Run = typeof window.api.runGlobalAsync

export function runOnPlatform (run: Run) {
  return run
}

export function initPlatform () {}

export function writeText (str: string) {
  if (!navigator.clipboard) {
    window.et.showErrorMessage('Clipboard API not available')
    return
  }
  try {
    return navigator.clipboard.writeText(str)
  } catch (err) {
    window.et.showErrorMessage('Failed to copy text: ' + err)
    return undefined
  }
}
