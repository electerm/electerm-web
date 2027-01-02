import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { generateSshKeyPair } from '../../src/app/common/ssh-keygen.js'
import defaultIdentities from '../../src/app/common/ssh-default-identities.js'
import ssh2 from '../../src/app/server/ssh2.js'
import { algDefault } from '../../src/app/server/ssh2-alg.js'
import { supported } from '../../src/app/server/ssh2-supported.js'
import { certificateIdentities, fingerprint, signerFingerprint } from '../../src/app/server/session-ssh/agent.js'
import { buildConnectOptions } from '../../src/app/server/session-ssh/options.js'

const { utils, OpenSSHAgent } = ssh2

function sshString (value) {
  const data = Buffer.from(value)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  return Buffer.concat([length, data])
}

// Generate a test certificate in either wire format without a system SSH agent.
function issueCertificate (type, key) {
  const ca = utils.parseKey(utils.generateKeyPairSync('ed25519').private)
  const body = Buffer.concat([
    sshString(type), sshString(Buffer.alloc(32)),
    key.getPublicSSH().subarray(4 + key.type.length),
    Buffer.alloc(8), Buffer.from([0, 0, 0, 1]),
    sshString('fixture'), sshString(sshString('user')),
    Buffer.alloc(8), Buffer.alloc(8, 255),
    sshString(''), sshString(''), sshString(''), sshString(ca.getPublicSSH())
  ])
  const signature = Buffer.concat([sshString(ca.type), sshString(ca.sign(body))])
  return Buffer.concat([body, sshString(signature)])
}

for (const [type, certType] of [
  ['mldsa44-ed25519', 'ssh-mldsa44-ed25519-cert'],
  ['mldsa44-ed25519@openssh.com', 'ssh-mldsa44-ed25519-cert-v01@openssh.com']
]) {
  test(type + ' key generation, certificate matching and SSH agent ordering', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'electerm-key-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const options = { type, dir, passphrase: 'fixture' }
    const name = 'ssh-' + type
    if (!supported.serverHostKey.includes(name)) {
      assert.ok(!algDefault().serverHostKey.includes(name))
      await assert.rejects(generateSshKeyPair(options), /Unsupported key type/)
      assert.deepEqual(await readdir(dir), [])
      return
    }
    assert.ok(algDefault().serverHostKey.includes(name))
    const pair = await generateSshKeyPair(options)
    assert.equal(basename(pair.privateKeyPath), 'id_mldsa44_ed25519')
    assert.ok(defaultIdentities.includes(basename(pair.privateKeyPath)))
    const key = utils.parseKey(await readFile(pair.privateKeyPath), options.passphrase)
    const pub = utils.parseKey(await readFile(pair.publicKeyPath))
    assert.equal(key.type, name)
    assert.equal(pub.type, name)
    const data = Buffer.from('fixture')
    assert.equal(pub.verify(data, key.sign(data)), true)

    const blob = issueCertificate(certType, key)
    const certificate = certType + ' ' + blob.toString('base64')
    const native = utils.parseKey(blob)
    assert.equal(signerFingerprint(native), fingerprint(pub))
    assert.deepEqual(certificateIdentities(name + ' ' + blob.toString('base64'), [pub]), [])
    assert.deepEqual(certificateIdentities(certificate, [native]), [native])
    assert.deepEqual(certificateIdentities(blob, [pub])[0].getCertificateBuffer(), blob)

    const keys = [pub, native]
    t.mock.method(OpenSSHAgent.prototype, 'getIdentities', cb => cb(null, keys))
    async function offers (settings) {
      const { agent, remainingAgent } = buildConnectOptions({ sshAgent: join(dir, 'fake-agent'), ...settings })
      const result = []
      for (const source of [agent, remainingAgent].filter(Boolean)) {
        const offered = await promisify(source.getIdentities).call(source)
        for (const key of offered) result.push(key.getCertificateBuffer?.() || key.getPublicSSH())
      }
      return result
    }
    const agentIdentity = fingerprint(pub)
    assert.deepEqual(await offers({ agentIdentity }), [pub.getPublicSSH(), blob])
    assert.deepEqual(await offers({ agentIdentity, certificate }), [blob, pub.getPublicSSH()])
    assert.deepEqual(await offers({ password: 'fallback', certificate }), [blob, pub.getPublicSSH()])
    keys.shift()
    assert.deepEqual(await offers({ agentIdentity }), [blob])
    assert.deepEqual(await offers({ agentIdentity, certificate }), [blob])
  })
}
