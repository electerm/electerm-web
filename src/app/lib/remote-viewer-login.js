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

function bindLogin (socket, { finishLoginRequest, sessionKey, temporary }) {
  return {
    request: { finishLoginRequest, viewerProof: proof(sessionKey, socket, 'viewer'), temporary },
    check: hostProof => verify(hostProof, proof(sessionKey, socket, 'host'))
  }
}

// Embedded Node lacks WebAssembly or ICU. The WebView does the password
// exchange and the embedded server binds the result to its own TLS socket.
export function webViewLogin (requests, challenge) {
  if (!Array.isArray(requests) || requests.length !== 2 ||
    !requests.every(value => typeof value === 'string' && value.length > 0 && value.length <= 1024)) {
    throw new Error('Invalid login requests.')
  }
  let dual
  return {
    start (both) {
      dual = both
      return both ? requests : requests[0]
    },
    async finish (socket, response) {
      const result = await challenge(response)
      if (typeof result?.finishLoginRequest !== 'string' || typeof result.sessionKey !== 'string' ||
        typeof result.temporary !== 'boolean' || (result.temporary && !dual)) throw new Error('Invalid login result.')
      return bindLogin(socket, result)
    }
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
      return bindLogin(socket, { ...result, temporary })
    }
  }
}
