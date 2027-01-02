import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import pug from 'pug'
import { build } from 'vite'
import { listItermThemes } from '../../src/app/lib/iterm-theme.js'
import { rendererAssets } from '../../src/app/lib/renderer-assets.js'
import { startupPalette } from '../../src/client/web-components/startup-theme.ts'

test('the active iTerm theme can be requested without sending the full catalog', async () => {
  const catalog = await listItermThemes()
  const [theme] = catalog
  assert.ok(catalog.length > 1)
  assert.deepEqual(await listItermThemes('iterm#' + theme.name), [theme])
  assert.deepEqual(await listItermThemes('iterm#unknown-theme-id'), [])
})

test('the loading page restores imported colors and falls back per invalid or missing entry', () => {
  const html = pug.renderFile('src/app/views/index.pug', { _global: { basePath: '/app' } })
  function firstPaint (saved) {
    const colors = {}
    const context = {
      window: {},
      document: { documentElement: { style: { setProperty: (key, value) => { colors[key] = value } } } },
      localStorage: { getItem: () => 'light' },
      sessionStorage: { getItem: key => key === 'electermWebTheme:/app' ? saved : null }
    }
    for (const [, script] of html.matchAll(/<script>(.*?)<\/script>/gs)) runInNewContext(script, context)
    return colors
  }
  const imported = startupPalette({
    main: 'rgb(245, 245, 245)', 'main-dark': 'hsl(0.5turn 0% 80%)', text: 'gray', primary: 'red'
  })
  assert.deepEqual(imported, { main: '#f5f5f5', 'main-dark': '#cccccc', text: '#808080' })
  assert.deepEqual(firstPaint(JSON.stringify(imported)), {
    '--main': '#f5f5f5', '--main-dark': '#cccccc', '--text': '#808080'
  })
  assert.deepEqual(startupPalette({ main: 'rgba(10, 20, 30, .5)', text: 'hsl(8xm 70% 60%)' }), { main: '#0a141e80' })
  assert.deepEqual(firstPaint(JSON.stringify({ main: 'url(invalid)', text: '#abc' })), {
    '--main': '#ededed', '--main-dark': '#cccccc', '--text': '#abc'
  })
  assert.equal(firstPaint('{')['--main'], '#ededed')
})

test('preloads static imports once and places lazy styles before user overrides when they load', () => {
  const manifest = {
    'src/client/entry-web/basic.ts': { file: 'basic.js', css: ['basic.css'] },
    'src/client/entry-web/electerm.tsx': {
      file: 'electerm.js',
      imports: ['shared', 'icons'],
      dynamicImports: ['editor'],
      css: ['shared.css', 'main.css']
    },
    shared: { file: 'shared.js', imports: ['icons'], css: ['shared.css'] },
    icons: { file: 'icons.js', imports: ['shared'] },
    editor: { file: 'editor.js', css: ['editor.css'] },
    'src/client/entry-web/worker.ts': { file: 'worker.js' }
  }
  const assets = rendererAssets(manifest)
  assert.deepEqual(assets, {
    preloadChunks: ['basic.js', 'electerm.js', 'shared.js', 'icons.js'],
    styles: ['basic.css', 'shared.css', 'main.css']
  })
  const html = pug.renderFile('src/app/views/index.pug', {
    ...assets, basePath: '/app', cdn: 'https://assets.example/app', _global: {}, version: 'test'
  })
  assert.match(html, /rel="modulepreload" href="https:\/\/assets.example\/app\/shared.js"/)
  assert.match(html, /rel="stylesheet" href="https:\/\/assets.example\/app\/main.css"/)
  assert.match(html, /<body><style id="theme-css"><\/style><style id="custom-css">/)
  assert.doesNotMatch(html, /editor\.|worker\./)
  delete manifest.icons
  assert.throws(() => rendererAssets(manifest), /missing renderer chunk.*icons/i)
})

test('the production bootstrap initializes window.pre before loading shared UI code', async () => {
  const { output } = await build({
    configFile: 'build/vite/conf.js',
    logLevel: 'silent',
    build: { write: false }
  })
  const files = new Map(output.map(item => [item.fileName, item]))
  assert.ok(output.some(chunk => chunk.moduleIds?.some(id => /web-components[\\/]vnc-clipboard\.ts$/.test(id))))
  assert.ok(output.some(chunk => chunk.moduleIds?.some(id => /web-components[\\/]web-xterm\.ts$/.test(id))))
  const manifest = JSON.parse(files.get('.vite/manifest.json').source)
  const { styles, preloadChunks } = rendererAssets(manifest)
  assert.ok(styles.length > 0)
  for (const name of [...styles, ...preloadChunks]) assert.ok(files.has(name), name)
  // Each advertised language must be loadable without preloading other dictionaries.
  const langs = JSON.parse(readFileSync(new URL(import.meta.resolve('@electerm/electerm-locales/locale-index.json')), 'utf8'))
  for (const { id } of langs) {
    const locale = manifest[`node_modules/@electerm/electerm-locales/dist/esm/${id}.mjs`]
    assert.ok(locale?.isDynamicEntry, id)
    assert.ok(!preloadChunks.includes(locale.file), id)
  }
  // The renderer delegates horizontal gestures to native tab scrolling.
  // The web override must hide only the scrollbar, including in Firefox.
  const css = styles.map(name => files.get(name).source).join('\n')
  assert.match(css, /\.vnc-session-mount\s*\{[^}]*zoom:\s*var\(--web-surface-zoom/)
  assert.match(css, /\.web-narrow-settings\)\s+\.setting-row-right\s*\{[^}]*display:\s*none/)
  assert.match(css, /\.tabs-inner\s*\{[^}]*scrollbar-width:\s*none/)
  assert.doesNotMatch(css, /\.tabs-inner\s*\{[^}]*overflow(?:-x)?:\s*(?:hidden|clip)/)
  // The picker filters dotfiles until the address bar's eye button is clicked.
  assert.doesNotMatch(css, /\.file-dialog-header[^{}]*\.anticon-eye(?:-invisible)?\b[^{}]*\{[^}]*display:\s*none/)
  // Keep the worker entry independent of the DOM and renderer chunks.
  const worker = manifest['src/client/entry-web/worker.ts']
  assert.deepEqual(files.get(worker.file).imports, [])

  // Rolldown can place a dependency shared with the file dialog into the
  // renderer chunk. Its top-level code needs the bridge and worker already set.
  const initial = new Set([manifest['src/client/entry-web/basic.ts'].file])
  for (const name of initial) {
    const chunk = files.get(name)
    for (const id of chunk.moduleIds) {
      assert.doesNotMatch(id, /electerm-react[\\/].*\.jsx?$/, name + ' imports ' + id)
    }
    for (const dep of chunk.imports) initial.add(dep)
  }
})
