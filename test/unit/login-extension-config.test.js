import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

test('a missing config is optional, a missing configured extension stops startup', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'electerm-config-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'package.json'), '{"type":"module"}')
  const loader = new URL('../../src/app/lib/conf.js', import.meta.url)
  const code = `import { getConf } from ${JSON.stringify(loader.href)}; await getConf()`
  const read = () => promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { cwd: dir })
  await read()
  const config = join(dir, 'config.js')
  await symlink(join(dir, 'unmounted-config.js'), config, 'file')
  await assert.rejects(read(), /ERR_MODULE_NOT_FOUND/)
  await unlink(config)
  await writeFile(join(dir, 'config.js'), "import './missing-extension.js'\n")
  await assert.rejects(read(), /ERR_MODULE_NOT_FOUND/)
  await writeFile(join(dir, 'config.js'), "throw new Error('invalid extension settings')\n")
  await assert.rejects(read(), /invalid extension settings/)
})
