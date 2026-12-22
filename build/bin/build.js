/**
 * build
 */
import { execSync } from 'node:child_process'

console.log('start build')

const timeStart = Date.now()

execSync('npm run vite-build', { stdio: 'inherit' })
await import('./copy.js')

const endTime = Date.now()
console.log(`done build in ${(endTime - timeStart) / 1000} s`)
