import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { loadSshConfig } from '../../src/app/lib/ssh-config.js'
import { firstHopOptions } from '../../src/app/server/session-ssh/hops.js'

test('imported jump hosts keep their own agent and ordered identities', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'electerm-web-config-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const configPath = path.join(dir, 'config')
  await writeFile(path.join(dir, 'relay.conf'), [
    'Host relay', '  HostName relay.example', '  User relay-user',
    '  IdentityAgent none', '  IdentitiesOnly yes', '  IdentityFile ~/.ssh/relay'
  ].join('\n'))
  await writeFile(configPath, [
    'Include "' + path.join(dir, '*.conf') + '"',
    'Host target', '  ProxyJump relay', '  IdentityFile "~/.ssh/target key"',
    'Host *', '  IdentitiesOnly no', '  IdentityFile ~/.ssh/%n-backup'
  ].join('\n'))
  const bookmarks = await loadSshConfig({ configPath, includeDefaultPaths: false })
  const target = bookmarks.find(bookmark => bookmark.title === 'target')
  const first = firstHopOptions(target)
  assert.equal(first.host, 'relay.example')
  assert.equal(first.useSshAgent, false)
  assert.deepEqual(first.identityFiles, ['~/.ssh/relay', '~/.ssh/relay-backup'])
  const [destination] = first.connectionHoppings
  assert.equal(destination.useSshAgent, true)
  assert.equal(destination.identitiesOnly, false)
  assert.deepEqual(destination.identityFiles, ['~/.ssh/target key', '~/.ssh/target-backup'])
})
