import type { ViewerLogin } from './remote-viewer.ts'

// The authenticated web server runs OPAQUE. Embedded builds supply a
// WebView implementation of this module when staging the mobile sources.
export function prepareLogin (password: string): ViewerLogin {
  return { credentials: { password } }
}
