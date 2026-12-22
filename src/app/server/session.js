import os from 'node:os'

// Legacy Windows consoles render ESC as a visible character, breaking OSC 633.
export function supportsLocalShellIntegration (platform = process.platform, release = os.release()) {
  return platform !== 'win32' || Number(release.split('.')[0]) >= 10
}

function getModulePath (type) {
  return `./session-${type}.js`
}
function getType (initOptions) {
  const type = initOptions.termType || initOptions.type
  const tail = [
    'telnet',
    'serial',
    'local',
    'rdp',
    'vnc',
    'spice',
    'ftp'
  ].includes(type)
    ? type
    : 'ssh'
  return tail
}

export const terminal = async function (initOptions, ws, sshPageOwner) {
  const type = getType(initOptions)
  if (initOptions.shareFrom !== undefined && type !== 'ssh') throw new Error('Source SSH connection unavailable')
  const modulePath = getModulePath(type)
  const { terminal } = await import(modulePath)
  return terminal(initOptions, ws, sshPageOwner)
}

export const testConnection = async (initOptions, ws) => {
  const type = getType(initOptions)
  const modulePath = getModulePath(type)
  const { testConnection } = await import(modulePath)
  return testConnection(initOptions, ws)
}
