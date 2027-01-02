import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

// The published renderer is copied by npm install. Add the web-only links to
// its Settings sidebar until the shared renderer exposes a navigation hook.
export default function settingsExtensions () {
  const tab = normalizePath(resolve(cwd, 'src/client/electerm-react/components/setting-panel/tab-settings.jsx'))
  return {
    name: 'settings-extensions',
    enforce: 'pre',
    transform (code, id) {
      if (id !== tab) return
      const replacements = [
        [
          "import { auto } from '@electerm/manate/react'",
          "import { auto } from '@electerm/manate/react'\nimport SettingsExtensionLinks from '../../../web-components/settings-extension-links.tsx'"
        ],
        [
          '        </nav>',
          `          <SettingsExtensionLinks links={store.settingsLinks} language={store.config.language || window.initLanguage} />
        </nav>`
        ]
      ]
      for (const [anchor, replacement] of replacements) {
        if (code.split(anchor).length !== 2) this.error(`Settings extension hook could not find a unique renderer anchor: ${anchor}`)
        code = code.replace(anchor, replacement)
      }
      return code
    }
  }
}
