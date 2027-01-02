// The picker browses the server's filesystem. A browser and its server can
// have different platforms, so use the separators advertised by the server.
function normalize (path: string) {
  return window.et.isWin ? path.replaceAll('/', '\\') : path
}

export function join (...parts: string[]) {
  const separator = window.et.isWin ? '\\' : '/'
  const path = normalize(parts.filter(Boolean).join(separator))
  if (!window.et.isWin) return path.replace(/\/{2,}/g, '/')
  const unc = path.startsWith('\\\\') ? '\\' : ''
  return unc + path.replace(/\\{2,}/g, '\\')
}

export function resolve (...paths: string[]) {
  const { isWin } = window.et
  const separator = isWin ? '\\' : '/'
  const resolved: string[] = []
  let root = ''
  for (const raw of paths) {
    let path = normalize(raw)
    const drive = isWin && /^(?:[a-z]:|\\\\[^\\]+\\[^\\]+)(?:\\|$)/i.exec(path)
    if (drive) {
      root = drive[0].replace(/\\$/, '') + separator
      path = path.slice(drive[0].length)
      resolved.length = 0
    } else if (path.startsWith(separator)) {
      root = root || separator
      resolved.length = 0
    }
    for (const part of path.split(separator)) {
      if (!part || part === '.') continue
      if (part === '..') resolved.pop()
      else resolved.push(part)
    }
  }
  return root + resolved.join(separator)
}

export function basename (path: string, ext?: string) {
  const separator = window.et.isWin ? '\\' : '/'
  const name = normalize(path).split(separator).filter(Boolean).at(-1) || ''
  return ext && name.endsWith(ext) ? name.slice(0, -ext.length) : name
}
