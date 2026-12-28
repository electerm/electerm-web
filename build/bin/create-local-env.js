import { constants, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function createLocalEnv (root) {
  // Leaving DB_PATH unset uses <project>/data, even if the checkout moves.
  try {
    copyFileSync(resolve(root, '.sample.env'), resolve(root, '.env'), constants.COPYFILE_EXCL)
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
  }
}
