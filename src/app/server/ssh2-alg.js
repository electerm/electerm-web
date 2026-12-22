/**
 * all supported ssh2 algorithms config
 */
import nodeCrypto from 'crypto'
import browserDH from 'diffie-hellman/browser.js'
import { supported, onlySupported, algDefault } from './ssh2-supported.js'

export { algDefault }

nodeCrypto.createDiffieHellmanGroup = browserDH.createDiffieHellmanGroup
nodeCrypto.createDiffieHellman = browserDH.createDiffieHellman

const negotiationFailures = {
  'no matching C->S cipher': 'cipher',
  'no matching S->C cipher': 'cipher',
  'no matching C->S MAC': 'hmac',
  'no matching S->C MAC': 'hmac',
  'no matching host key format': 'serverHostKey'
}

export const canRetryWithAltAlgorithms = (err, bookmark = {}) =>
  typeof err?.message === 'string' && Object.entries(negotiationFailures).some(
    ([message, key]) => err.message.includes(message) && !bookmark[key]?.length
  )

// A failed negotiation can be retried with the legacy CBC ciphers and
// ssh-rsa/ssh-dss host keys that older devices still require.
export const algAlt = () => ({
  ...algDefault(),
  cipher: onlySupported([
    'aes128-ctr',
    'aes192-ctr',
    'aes256-ctr',
    'aes128-gcm',
    'aes128-gcm@openssh.com',
    'aes256-gcm',
    'aes256-gcm@openssh.com',
    'aes256-cbc',
    'aes192-cbc',
    'aes128-cbc',
    'blowfish-cbc',
    '3des-cbc',
    'arcfour256',
    'arcfour128',
    'arcfour'
  ], supported.cipher),
  serverHostKey: onlySupported([
    'ssh-rsa',
    'ssh-ed25519',
    'ssh-mldsa44-ed25519',
    'ssh-mldsa44-ed25519@openssh.com',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
    'ssh-dss',
    'rsa-sha2-512',
    'rsa-sha2-256'
  ], supported.serverHostKey)
})

export const bookmarkAlgorithms = (bookmark, legacy = false) => {
  const algorithms = legacy ? algAlt() : algDefault()
  for (const [key, names] of Object.entries(supported)) {
    const preference = bookmark[key]
    if (preference == null || preference.length === 0) continue
    // Imported bookmarks can come from a different runtime. Preserve the
    // supported subset in order and never widen an explicit list to defaults.
    const usable = Array.isArray(preference) ? onlySupported(preference, names) : []
    if (!usable.length) throw new Error(`No supported SSH ${key} algorithm in bookmark: ${preference}`)
    algorithms[key] = usable
  }
  return algorithms
}
