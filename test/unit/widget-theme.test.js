import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWidget, stopWidget, widgetAssetInstances } from '../../src/app/widgets/load-widget.js'

test('theme hooks receive only declared settings and fall back to valid colors', async t => {
  const root = await mkdtemp(join(tmpdir(), 'electerm-widget-theme-'))
  const previous = process.env.DATA_PATH
  process.env.DATA_PATH = root
  t.after(async () => {
    if (previous === undefined) delete process.env.DATA_PATH
    else process.env.DATA_PATH = previous
    await rm(root, { recursive: true, force: true })
  })
  const dir = join(root, 'widgets', 'theme-test')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'theme.js'), 'self.electerm.onThemeApply(() => ({}))')
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    electerm: {
      assets: { js: ['theme.js'], settings: ['accent', 'background', 'active', 'level', 'palette'] },
      configs: [
        { name: 'accent', type: 'color', default: '#ABCDEF' },
        { name: 'background', type: 'color', default: 'invalid' },
        { name: 'active', type: 'boolean' },
        { name: 'level', type: 'number' },
        { name: 'palette', type: 'select', choices: ['dark blue'] },
        { name: 'private', type: 'string' }
      ]
    }
  }))
  const { instanceId } = await runWidget('theme-test', {
    accent: 'invalid', active: false, level: '2', palette: 'dark blue', private: 'hidden'
  })
  try {
    const [assets] = widgetAssetInstances()
    assert.deepEqual(assets.settings, {
      accent: '#ABCDEF', background: '#000000', active: false, level: 2, palette: 'dark blue'
    })
    assert.deepEqual(assets.tokens, [])
    assert.deepEqual(assets.numbers, { level: 2 })
  } finally {
    await stopWidget(instanceId)
  }
  assert.deepEqual(widgetAssetInstances(), [])
})
