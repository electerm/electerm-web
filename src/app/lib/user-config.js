/**
 * user-controll.json controll
 */

import { migrateUserConfig } from './init.js'
import { dbAction } from './db.js'
import { userConfigId } from '../common/constants.js'
import log from '../common/log.js'
import aiDefaults from '../common/ai-config-defaults.js'

let pendingSave = Promise.resolve()

export function saveUserConfig (userConfig) {
  const save = pendingSave.then(() => persistUserConfig(userConfig))
  pendingSave = save.catch(() => {})
  return save
}

async function persistUserConfig (userConfig) {
  const q = {
    _id: userConfigId
  }
  const stored = await dbAction('data', 'findOne', q)
  const config = { ...stored, ...userConfig, ...q }
  migrateUserConfig(config)
  delete config.host
  delete config.terminalTypes
  delete config.tokenElecterm
  delete config.port
  delete config.server
  delete config.wsPort
  delete config.wsHost
  delete config.useSystemTitleBar
  // `debug` is the one setting that changes the log level itself, and the app
  // is already running when it is flipped -- apply it here so the trace shows
  // up without a restart (the server process picks it up per session, see
  // ../server/session-ssh.js)
  if ('debug' in userConfig) {
    log.setDebugMode(!!userConfig.debug)
  }
  if ('activeAIConfigId' in config) {
    for (const key of Object.keys(aiDefaults)) delete config[key]
  }
  await dbAction('data', 'update', q, config, {
    upsert: true
  })
}
