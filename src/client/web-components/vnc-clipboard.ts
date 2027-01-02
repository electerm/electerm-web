import { type ClipboardOptions, VncClipboardSync as SharedClipboardSync } from '../electerm-react/components/vnc/clipboard-sync.js'

export class VncClipboardSync extends SharedClipboardSync {
  cancelPaste?: () => void
  revisionAtPaste?: number

  constructor (options: ClipboardOptions) {
    super(options)
    const keyDown = this.handleKeyDown
    const sendCached = this.send
    const detach = this.detach
    this.detach = () => {
      this.cancelPaste?.()
      detach()
    }
    this.handleKeyDown = event => {
      if (event.isTrusted) keyDown(event)
    }
    // The shared shortcut filter calls send() only for a paste. Mouse clicks
    // pass the event directly and must never prompt for clipboard access.
    this.send = event => {
      if (!event) return this.paste()
      if (!this.cancelPaste && window.pre.getClipboardRevision() !== this.revisionAtPaste) sendCached()
    }
  }

  paste () {
    const rfb = this.getRfb()
    if (!rfb || rfb.viewOnly || this.cancelPaste) return
    // An external copy can make the app's synchronous cache stale. Ignore
    // it until the next in-app copy, even if that copy has identical text.
    this.revisionAtPaste = window.pre.getClipboardRevision()
    if (!navigator.clipboard?.readText) return

    // noVNC processes the key in the same event dispatch. Keep its outgoing
    // keys (including modifier releases) in order until the read completes.
    const sendKey = rfb.sendKey
    const keys: Parameters<typeof sendKey>[] = []
    rfb.sendKey = (...args) => keys.push(args)
    const restore = () => {
      clearTimeout(timer)
      this.cancelPaste = undefined
      rfb.sendKey = sendKey
    }
    const finish = (text?: string) => {
      if (this.cancelPaste !== restore) return
      restore()
      if (this.getRfb() !== rfb || rfb.viewOnly) return
      if (text && text !== this.last) {
        try {
          rfb.clipboardPasteFrom(text)
          this.last = text
        } catch {
          // A disconnected server may reject the clipboard update.
        }
      }
      for (const args of keys) rfb.sendKey(...args)
    }
    this.cancelPaste = restore
    // A browser permission prompt may remain unanswered indefinitely.
    const timer = setTimeout(finish, 1500)
    try {
      navigator.clipboard.readText().then(finish, () => finish())
    } catch {
      finish()
    }
  }
}
