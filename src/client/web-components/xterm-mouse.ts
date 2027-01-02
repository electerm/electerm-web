type Point = Pick<MouseEvent, 'clientX' | 'clientY'>

// xterm reads client coordinates relative to getBoundingClientRect(), then
// divides by unzoomed cell sizes. Convert just that offset, leaving the native
// event intact for the rest of the UI, including context menus.
function localPoint (event: Point, element: HTMLElement): Point {
  const zoom = window.api.getZoomFactor()
  if (zoom === 1) return event
  const { left, top } = element.getBoundingClientRect()
  return {
    clientX: left + (event.clientX - left) / zoom,
    clientY: top + (event.clientY - top) / zoom
  }
}

// The pinned xterm exposes no public hook for these conversions. Keep the
// internal services here, scoped to the terminal created by open().
interface TerminalCore {
  _mouseCoordsService?: {
    getCoords(event: Point, element: HTMLElement, columns: number, rows: number, selection?: boolean): [number, number] | undefined
    getMouseReportCoords(event: Point, element: HTMLElement): { col: number, row: number, x: number, y: number } | undefined
  }
  _selectionService?: {
    _screenElement: HTMLElement
    _getMouseEventScrollAmount(event: Point): number
  }
}

const adapted = new WeakSet<object>()

export function adaptTerminalMouse (terminal: object) {
  const core = (terminal as { _core?: TerminalCore })._core
  const mouse = core?._mouseCoordsService
  if (!mouse || adapted.has(mouse)) return
  adapted.add(mouse)
  const { getCoords, getMouseReportCoords } = mouse
  mouse.getCoords = (event, element, ...args) =>
    getCoords.call(mouse, localPoint(event, element), element, ...args)
  mouse.getMouseReportCoords = (event, element) =>
    getMouseReportCoords.call(mouse, localPoint(event, element), element)

  // Drag auto-scroll measures the pointer separately from cell selection.
  const selection = core?._selectionService
  if (selection?._getMouseEventScrollAmount) {
    const scrollAmount = selection._getMouseEventScrollAmount
    selection._getMouseEventScrollAmount = event =>
      scrollAmount.call(selection, localPoint(event, selection._screenElement))
  }
}
