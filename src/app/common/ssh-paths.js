import os from 'node:os'
import path from 'node:path'

export function expandKeyPath (file) {
  return /^~(?:$|[/\\])/.test(file) ? path.resolve(os.homedir(), file.slice(2)) : file
}

export function agentSocket (setting) {
  if (!setting || setting === 'SSH_AUTH_SOCK') return process.env.SSH_AUTH_SOCK
  if (setting === 'none') return undefined
  const variable = /^\$(?:\{(\w+)\}|(\w+))$/.exec(setting)
  if (variable) return process.env[variable[1] || variable[2]]
  return expandKeyPath(setting)
}
