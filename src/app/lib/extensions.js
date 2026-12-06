export function getLoginExtension (extensions) {
  const providers = extensions.filter(ext => ext && 'login' in ext)
  if (providers.length > 1) throw new Error('Configure only one login extension')
  if (providers.length && !providers[0].login) throw new Error('Missing login extension')
  return providers[0]?.login
}

export async function applyExtensions (app, requireSession, extensions) {
  for (const ext of extensions) {
    if (ext?.appExtend) {
      await ext.appExtend(app, requireSession, (err, req, res, next) => next(err))
    }
  }
}
