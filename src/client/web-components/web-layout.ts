import { mobileBreakpoint, splitMap } from '../electerm-react/common/constants/layout.js'

let scheduled = false

// CSS zoom leaves window.innerWidth in unscaled pixels. Use the same visible
// width for both the mobile UI and the decision to collapse split panes.
export function resizeWebLayout () {
  if (scheduled) return
  scheduled = true
  window.requestAnimationFrame(() => {
    scheduled = false
    const { store, screen } = window
    const factor = window.api.getZoomFactor()
    const innerWidth = Math.round(window.innerWidth / factor)
    const isMobile = innerWidth <= mobileBreakpoint
    store.storeAssign({
      innerWidth,
      height: Math.round(window.innerHeight / factor),
      screenWidth: screen.width,
      screenHeight: screen.height,
      isMaximized: false,
      isMobile
    })
    if (isMobile && store.layout !== splitMap.c1) store.setLayout(splitMap.c1)
  })
}
