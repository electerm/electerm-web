import type { ViewerLogin } from './remote-viewer.ts'

// Only start requests and the matching proof cross the loopback socket.
// The password and client login states stay in the WebView.
export async function prepareLogin (password: string): Promise<ViewerLogin> {
  const opaque = await import('@serenity-kit/opaque')
  await opaque.ready
  const logins = [opaque.client.startLogin({ password }), opaque.client.startLogin({ password })]
  return {
    credentials: { requests: logins.map(item => item.startLoginRequest) },
    finish (response) {
      const responses = Array.isArray(response) ? response : [response]
      if (responses.length !== 1 && responses.length !== 2) throw new Error('Invalid login response.')
      for (const [i, loginResponse] of responses.entries()) {
        const { clientLoginState } = logins[i]
        const result = opaque.client.finishLogin({ clientLoginState, loginResponse, password })
        if (result) {
          const { finishLoginRequest, sessionKey } = result
          return { finishLoginRequest, sessionKey, temporary: i === 1 }
        }
      }
      throw new Error('Authentication failed.')
    }
  }
}
