// Use the standalone ESM list. Importing a shared renderer chunk at this
// point would run its top-level code before window.pre has been installed.
import deniedFields from '../../app/common/dangerous-session-fields.js'

// The browser's ?init= value is a link. Apply the same restrictions as Quick
// Connect, including the JSON inside options.opts and nested jump hosts.
function sessionField (key: string, value: unknown) {
  if (key === '__proto__' || deniedFields.includes(key)) return undefined
  if (key !== 'sshTunnels') return value
  if (!Array.isArray(value)) return []
  return value.filter(tunnel => tunnel?.sshTunnel === 'forwardLocalToRemote' || tunnel?.sshTunnel === 'dynamicForward')
}

function isRecord (input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input)
}

export function webLaunch (search: string): Record<string, unknown> | null {
  const raw = new URLSearchParams(search).get('init')
  if (!raw) return null
  try {
    const launch: unknown = JSON.parse(raw, sessionField)
    if (!isRecord(launch)) return null
    if (launch.argv && (!Array.isArray(launch.argv) || !launch.argv.every((arg: unknown) => typeof arg === 'string'))) return null
    if (launch.options !== undefined && !isRecord(launch.options)) return null
    if (launch.options?.opts) {
      if (typeof launch.options.opts !== 'string') return null
      const overrides = JSON.parse(launch.options.opts, sessionField)
      launch.options.opts = JSON.stringify(overrides)
    }
    // Only the desktop process can hand the renderer a local .vv file.
    delete launch.vvFile
    return launch
  } catch {
    return null
  }
}
