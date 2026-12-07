import { isAbsolute } from 'node:path'

export function getLoginExtension (extensions) {
  const providers = extensions.filter(ext => ext && 'login' in ext)
  if (providers.length > 1) throw new Error('Configure only one login extension')
  if (providers.length && !providers[0].login) throw new Error('Missing login extension')
  return providers[0]?.login
}

export function getSettingsExtensions (extensions, authEnabled) {
  const pages = new Map()
  for (const ext of extensions) {
    if (!ext || !('settings' in ext)) continue
    if (!Array.isArray(ext.settings)) throw new Error('Extension settings must be an array')
    for (const page of ext.settings) {
      const { id, title, clientFile } = page || {}
      if (typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
        throw new Error('Settings extension IDs must be lowercase and hyphen-separated')
      }
      if (pages.has(id)) throw new Error(`Duplicate settings extension ID: ${id}`)
      const labels = title && typeof title === 'object' && !Array.isArray(title)
        ? Object.values(title)
        : [title]
      if (!labels.length || labels.some(label => typeof label !== 'string' || !label.trim())) {
        throw new Error(`Invalid title for settings extension: ${id}`)
      }
      if (typeof clientFile !== 'string' || !isAbsolute(clientFile)) {
        throw new Error(`Settings extension ${id} requires an absolute clientFile path`)
      }
      pages.set(id, { id, title, clientFile })
    }
  }
  if (pages.size && !authEnabled) throw new Error('Settings extensions require ENABLE_AUTH')
  return pages
}

export async function applyExtensions (app, requireSession, extensions) {
  for (const ext of extensions) {
    if (ext?.appExtend) {
      await ext.appExtend(app, requireSession, (err, req, res, next) => next(err))
    }
  }
}
