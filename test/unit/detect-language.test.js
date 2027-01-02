import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { detectLanguage, defaultLanguage, loadDictionary, loadWebLanguage } from '../../src/client/web-components/detect-language.ts'

const langs = JSON.parse(readFileSync(new URL(import.meta.resolve('@electerm/electerm-locales/locale-index.json')), 'utf8'))

test('changing languages during startup installs the latest selection and keeps later switches working', async t => {
  globalThis.window = {}
  t.after(() => { delete globalThis.window })
  const store = { _config: { language: 'zh_tw' }, activeLanguage: '' }
  const first = Promise.withResolvers()
  const load = id => id === 'zh_tw' ? first.promise : { lang: { id } }
  const startup = loadWebLanguage(store, langs, load)
  store._config.language = 'sv_se'
  first.resolve({ lang: { id: 'zh_tw' } })
  await startup
  assert.equal(store.activeLanguage, 'sv_se')
  assert.deepEqual(Object.keys(window.langMap), ['sv_se'])
  store._config.language = 'fr_fr'
  await loadWebLanguage(store, langs, load)
  assert.equal(store.activeLanguage, 'fr_fr')
  assert.equal(window.langMap.fr_fr.lang.id, 'fr_fr')
})

test('a failed locale chunk falls back to English without preventing later language changes', async t => {
  t.mock.method(console, 'warn', () => {})
  const requests = []
  const load = async id => {
    requests.push(id)
    if (id === 'zh_tw') throw new Error('missing chunk')
    return { lang: { bookmarks: id === 'sv_se' ? 'Bokmärken' : 'Bookmarks' } }
  }
  const fallback = await loadDictionary('zh_tw', load)
  assert.equal(fallback.id, 'en_us')
  assert.equal(fallback.locale.lang.bookmarks, 'Bookmarks')
  const selected = await loadDictionary('sv_se', load)
  assert.equal(selected.id, 'sv_se')
  assert.equal(selected.locale.lang.bookmarks, 'Bokmärken')
  assert.deepEqual(requests, ['zh_tw', 'en_us', 'sv_se'])
})

test('missing dictionaries leave label keys usable and attempt English only once', async t => {
  t.mock.method(console, 'warn', () => {})
  for (const language of ['en_us', 'zh_tw']) {
    const requests = []
    const result = await loadDictionary(language, async id => {
      requests.push(id)
      throw new Error('offline')
    })
    assert.deepEqual(requests, language === 'en_us' ? ['en_us'] : ['zh_tw', 'en_us'])
    assert.deepEqual(result, { id: 'en_us', locale: { lang: {} } })
  }
})

test('detectLanguage: navigator.languages is already ordered, first match wins', () => {
  assert.equal(detectLanguage(['zh-CN', 'zh', 'en'], langs), 'zh_cn')
  assert.equal(detectLanguage(['en-US', 'en'], langs), 'en_us')
  assert.equal(detectLanguage(['fr-FR', 'fr'], langs), 'fr_fr')
  assert.equal(detectLanguage(['sv-SE', 'sv'], langs), 'sv_se')
})

test('detectLanguage: simplified / traditional Chinese', () => {
  const cases = {
    'zh-CN': 'zh_cn',
    'zh-Hans-CN': 'zh_cn',
    'zh-SG': 'zh_cn',
    zh: 'zh_cn',
    'zh-TW': 'zh_tw',
    'zh-HK': 'zh_tw',
    'zh-Hant': 'zh_tw',
    'zh-Hant-CN': 'zh_tw',
    'zh-Hans-TW': 'zh_cn',
    'zh-Hant-TW': 'zh_tw'
  }
  for (const [tag, expected] of Object.entries(cases)) {
    assert.equal(detectLanguage([tag], langs), expected, tag)
  }
})

test('detectLanguage: region falls back to the only locale of that language', () => {
  assert.equal(detectLanguage(['en-GB', 'en'], langs), 'en_us')
  assert.equal(detectLanguage(['de-AT', 'de'], langs), 'de_de')
  assert.equal(detectLanguage('pt-PT', langs), 'pt_br')
  assert.equal(detectLanguage('ja', langs), 'ja_jp')
  assert.equal(detectLanguage(['uk-UA', 'en'], langs), 'uk_ua')
  assert.equal(detectLanguage(['zh-US', 'en'], langs), 'zh_cn')
})

test('detectLanguage: unusable input falls back to the default', () => {
  for (const prefs of ['', '   ', null, undefined, true, {}, [], ['  ']]) {
    assert.equal(detectLanguage(prefs, langs), defaultLanguage)
  }
  // a language with no locale in the pack is not guessed at
  assert.equal(detectLanguage(['sr-Latn-RS', 'sr'], langs), defaultLanguage)
})

test('detectLanguage: no lang list means no matching, never a crash', () => {
  for (const list of [undefined, null, [], [{ id: 'zh_cn' }], [{ id: 'zh_cn', match: '(' }]]) {
    assert.equal(detectLanguage(['zh-CN'], list), defaultLanguage)
  }
})
