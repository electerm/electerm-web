export function settingsExtensionRoutes (app, requireSession, pages) {
  if (!pages.size) return
  app.get('/api/settings-extensions/:id', requireSession, (req, res) => {
    const page = pages.get(req.params.id)
    if (!page) return res.sendStatus(404)
    res.set('X-Content-Type-Options', 'nosniff').type('js').sendFile(page.clientFile, {
      cacheControl: false,
      dotfiles: 'allow'
    })
  })
}
