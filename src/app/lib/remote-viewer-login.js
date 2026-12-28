// Viewer half of Electerm desktop's OPAQUE exchange (electerm-remote/2 and /3).
import { createHmac, timingSafeEqual } from 'node:crypto'

// Bind both proofs to this TLS connection before exchanging WebRTC
// descriptions. The self-signed certificate alone does not identify a host.
function proof (sessionKey, socket, role) {
  const binding = socket.exportKeyingMaterial(32, 'EXPORTER-Electerm-Remote-v2')
  return createHmac('sha256', Buffer.from(sessionKey, 'base64url'))
    .update(role).update(binding).digest('base64url')
}

function verify (actual, expected) {
  if (typeof actual !== 'string' || Buffer.byteLength(actual) !== expected.length ||
    !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) {
    throw new Error('Authentication failed.')
  }
}

export async function viewerLogin (password) {
  if (!password || typeof password !== 'string' || password.length > 256) throw new Error('Enter a remote password.')
  const opaque = await import('@serenity-kit/opaque')
  await opaque.ready
  // Each registration gets an independent OPAQUE exchange. The viewer
  // supplies one password and completes only the matching exchange.
  const logins = [opaque.client.startLogin({ password })]
  return {
    start (both) {
      if (!both) return logins[0].startLoginRequest
      logins.push(opaque.client.startLogin({ password }))
      return logins.map(item => item.startLoginRequest)
    },
    finish (socket, response) {
      const responses = logins.length === 2 ? response : [response]
      if (!Array.isArray(responses) || responses.length !== logins.length) throw new Error('Invalid login response.')
      let result, temporary
      for (const [i, { clientLoginState }] of logins.entries()) {
        result = opaque.client.finishLogin({ clientLoginState, loginResponse: responses[i], password })
        if (result) {
          temporary = i === 1
          break
        }
      }
      if (!result) throw new Error('Authentication failed.')
      const { finishLoginRequest, sessionKey } = result
      return {
        request: { finishLoginRequest, viewerProof: proof(sessionKey, socket, 'viewer'), temporary },
        check: hostProof => verify(hostProof, proof(sessionKey, socket, 'host'))
      }
    }
  }
}
