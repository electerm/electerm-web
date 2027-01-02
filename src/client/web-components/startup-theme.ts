import { formatHex8, modeHsl, modeRgb, useMode } from 'culori/fn'

// Imported themes can use CSS names, RGB, or HSL. Normalize these on the
// way out so the loading page needs only a hex check before applying them.
useMode(modeRgb)
useMode(modeHsl)

export function startupPalette (theme: Record<string, unknown>) {
  const colors: Record<string, string> = {}
  for (const key of ['main', 'main-dark', 'text']) {
    const value = theme[key]
    if (typeof value !== 'string' || value.length > 64) continue
    try {
      const hex = formatHex8(value.trim().toLowerCase())
      if (hex) colors[key] = hex.endsWith('ff') ? hex.slice(0, 7) : hex
    } catch { /* Ignore a malformed entry without losing the other colors. */ }
  }
  return colors
}
