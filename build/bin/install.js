import pkg from 'shelljs'
import { createLocalEnv } from './create-local-env.js'

const { echo, rm, cp } = pkg

createLocalEnv(process.cwd())

echo('install required modules')

rm('-rf', 'src/client/electerm-react')
cp('-r', 'node_modules/@electerm/electerm-react/client', 'src/client/electerm-react')
echo('done install required modules')
