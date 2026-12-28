import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { loadSshConfig } from '../../src/app/lib/ssh-config.js'
import { firstHopOptions } from '../../src/app/server/session-ssh/hops.js'

test('SSH config accepts compound keepalive durations and ignores invalid or overflowing timers', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'electerm-keepalive-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const configPath = path.join(dir, 'config')
  const cases = [
    ['0', 0], ['15', 15000], ['1h30M', 5400000], ['2m5', 125000], ['1w', 604800000],
    ['5ms', undefined], ['-1', undefined], ['2147484', undefined]
  ]
  await writeFile(configPath, cases.map(([value], i) => `Host test${i}\n  ServerAliveInterval ${value}`).join('\n'))
  const bookmarks = await loadSshConfig({ configPath, includeDefaultPaths: false })
  assert.deepEqual(bookmarks.map(b => b.keepaliveInterval), cases.map(([, expected]) => expected))
})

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
