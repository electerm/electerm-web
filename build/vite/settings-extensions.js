import { resolve } from 'node:path'
import { normalizePath } from 'vite'
import { cwd } from './common.js'

// The published renderer is copied by npm install. Add only the sidebar and
// content hooks to its Settings tab until the shared renderer exposes them.
export default function settingsExtensions () {
  const tab = normalizePath(resolve(cwd, 'src/client/electerm-react/components/setting-panel/tab-settings.jsx'))
  return {
    name: 'settings-extensions',
    enforce: 'pre',
    transform (code, id) {
      if (id !== tab) return
      const replacements = [
        [
          "import { auto } from 'manate/react'",
          "import { auto } from 'manate/react'\nimport SettingsExtension, { getExtensionItems } from '../../../web-components/settings-extension.jsx'"
        ],
        [
          '  if (sid === settingSyncId) {',
          `  const lang = store.config.language || window.initLanguage
  const extensionItems = getExtensionItems(store.settingsExtensions, lang)
  const extension = extensionItems.find(item => item.id === sid)
  if (extension) {
    elem = <SettingsExtension key={sid} page={extension} lang={lang} store={store} />
  } else if (sid === settingSyncId) {`
        ],
        ['<SettingCol>', '<SettingCol currentLabel={extension?.title}>'],
        ['listProps.list.map(item => {', '[...listProps.list, ...extensionItems].map(item => {']
      ]
      for (const [anchor, replacement] of replacements) {
        if (code.split(anchor).length !== 2) this.error(`Settings extension hook could not find a unique renderer anchor: ${anchor}`)
        code = code.replace(anchor, replacement)
      }
      return code
    }
  }
}
