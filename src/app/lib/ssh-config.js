import fs from 'node:fs'
import os from 'node:os'
import uid from '../common/uid.js'
import { expandKeyPath } from '../common/ssh-paths.js'
import { loadAndConvertAsync } from 'ssh-config-loader'
import identityNames from '../common/ssh-default-identities.js'

const defaultIdentities = identityNames.map(name => '~/.ssh/' + name)

async function prepareEndpoint (bookmark) {
  // Use local signing identities even on downstream hops. An explicit
  // IdentityFile none is an empty list and must not restore the defaults.
  bookmark.identityFiles ??= [...defaultIdentities]
  // A saved identity list is restricted by default in Electerm.
  if (bookmark.identitiesOnly === true) delete bookmark.identitiesOnly
  else bookmark.identitiesOnly = false
  bookmark.useSshAgent ??= true
  // Authentication does not opt a bookmark into agent forwarding.
  delete bookmark.agentForward

  // Electerm snapshots public certificates but keeps private keys on disk.
  const certificates = []
  for (const file of bookmark.certificateFiles || []) {
    try {
      const certificate = (await fs.promises.readFile(expandKeyPath(file), 'utf8')).trim()
      if (certificate) certificates.push(certificate)
    } catch (err) {
      console.warn('could not import SSH certificate', file, err.message)
    }
  }
  delete bookmark.certificateFiles
  delete bookmark.certificatePath
  if (certificates.length) bookmark.certificate = certificates.join('\n')
}

export async function loadSshConfig (options = {}) {
  const bookmarks = await loadAndConvertAsync({
    configPath: options.configPath,
    includeDefaultPaths: options.includeDefaultPaths,
    defaultUsername: options.defaultUsername || process.env.USER || process.env.USERNAME || os.userInfo().username,
    defaultPort: options.defaultPort,
    readIdentityFiles: false,
    useOpenSSH: true,
    onSkip: (alias, reason) => console.warn('skipping SSH bookmark', alias, reason)
  })
  for (const bookmark of bookmarks) {
    await prepareEndpoint(bookmark)
    for (const hop of bookmark.connectionHoppings || []) {
      hop.id = uid()
      await prepareEndpoint(hop)
    }
  }
  return bookmarks
}
