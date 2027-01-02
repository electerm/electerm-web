import { Terminal as Xterm } from '@xterm/xterm'
import { adaptTerminalMouse } from './xterm-mouse.ts'

export class Terminal extends Xterm {
  open (parent: HTMLElement) {
    super.open(parent)
    adaptTerminalMouse(this)
  }
}
