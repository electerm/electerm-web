export function getLoginExtension (extensions) {
  const providers = extensions.filter(ext => ext && 'login' in ext)
  if (providers.length > 1) throw new Error('Configure only one login extension')
  if (providers.length && !providers[0].login) throw new Error('Missing login extension')
  return providers[0]?.login
}

export function getSettingsLinks (extensions, authEnabled) {
  const links = []
  const ids = new Set()
  for (const ext of extensions) {
    if (!ext || !('settings' in ext)) continue
    if (!Array.isArray(ext.settings)) throw new Error('Extension settings must be an array')
    for (const link of ext.settings) {
      const { id, title, path } = link || {}
      if (typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
        throw new Error('Settings extension IDs must be lowercase and hyphen-separated')
      }
      if (ids.has(id)) throw new Error(`Duplicate settings extension ID: ${id}`)
      const labels = title && typeof title === 'object' && !Array.isArray(title)
        ? Object.values(title)
        : [title]
      if (!labels.length || labels.some(label => typeof label !== 'string' || !label.trim())) {
        throw new Error(`Invalid title for settings extension: ${id}`)
      }
      links.push({ id, title, path: settingsPath(path, id) })
      ids.add(id)
    }
  }
  if (links.length && !authEnabled) throw new Error('Settings extensions require ENABLE_AUTH')
  return links
}

function settingsPath (path, id) {
  const origin = 'https://electerm.invalid'
  const url = typeof path === 'string' && path.startsWith('/') &&
    !path.startsWith('//') && !path.includes('\\') && URL.parse(path, origin)
  if (!url || url.origin !== origin || url.pathname.startsWith('//')) {
    throw new Error(`Settings extension ${id} requires a same-origin path starting with /`)
  }
  return url.pathname + url.search + url.hash
}

export async function applyExtensions (app, requireSession, extensions) {
  for (const ext of extensions) {
    if (ext?.appExtend) {
      await ext.appExtend(app, requireSession, (err, req, res, next) => next(err))
    }
  }
}
