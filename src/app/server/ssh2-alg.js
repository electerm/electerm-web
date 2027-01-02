/**
 * all supported ssh2 algorithms config
 */
import nodeCrypto from 'crypto'
import browserDH from 'diffie-hellman/browser.js'
import { supported, onlySupported, algDefault } from './ssh2-supported.js'

export { algDefault }

nodeCrypto.createDiffieHellmanGroup = browserDH.createDiffieHellmanGroup
nodeCrypto.createDiffieHellman = browserDH.createDiffieHellman

export const bookmarkAlgorithms = (bookmark) => {
  const algorithms = algDefault()
  for (const [key, names] of Object.entries(supported)) {
    const preference = bookmark[key]
    if (preference == null || preference.length === 0) continue
    // Imported bookmarks can come from a different runtime. Preserve the
    // supported subset in order and never widen an explicit list to defaults.
    const usable = Array.isArray(preference) ? onlySupported(preference, names) : []
    if (!usable.length) {
      const err = new Error(`No supported SSH ${key} algorithm in bookmark: ${preference}`)
      err.code = 'ERR_SSH_ALGORITHMS'
      throw err
    }
    algorithms[key] = usable
  }
  return algorithms
}
