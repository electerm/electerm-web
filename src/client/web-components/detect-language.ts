/**
 * pick an electerm language id from the browser's language preferences
 *
 * The web app has no server round trip to spare here: the index page can be a
 * prebuilt static file (no SSR, nothing to read an Accept-Language header on),
 * so the browser answers for itself. `navigator.languages` is the same ordered
 * preference list an Accept-Language header would carry, minus proxies and CDN
 * caches that may rewrite or drop it.
 *
 * The matching patterns are not duplicated here: every locale shipped in
 * @electerm/electerm-locales carries a `match` regex for exactly this job
 * (`zh_cn` -> `zh(-|_)cn|zh(-|_)mo|zh(-|_)sg`), and the whole list already
 * ships in the locale index used by the settings dropdown. So
 * this module stays dependency-free and only needs that list passed in.
 */

type LoadLocale = (id: string) => Promise<WebLocale>
type Matchers = [string, RegExp][]

export const defaultLanguage = 'en_us'

export async function loadWebLanguage (store: Pick<WebStore, '_config' | 'activeLanguage'>, langs: Language[], load: LoadLocale) {
  do {
    const config = store._config
    if (!config.language || !langs.some(item => item.id === config.language)) {
      config.language = detectLanguage(navigator.languages || navigator.language, langs)
    }
    const { language } = config
    const { id, locale } = await loadDictionary(language, load)
    if (store._config.language === language) {
      window.langMap = { [id]: locale }
      store.activeLanguage = id
      return
    }
    // Settings are usable during startup. Follow the latest choice until
    // the first dictionary is installed. Later changes start their own loads.
  } while (!store.activeLanguage)
}

// A failed dictionary request must not block loading bookmarks or sessions.
// Keep this fallback separate from the user's saved language preference.
export async function loadDictionary (language: string, load: LoadLocale) {
  for (const id of new Set([language, defaultLanguage])) {
    try {
      return { id, locale: await load(id) }
    } catch (err) {
      console.warn('Could not load language ' + id, err)
    }
  }
  // window.translate falls back to the label key for missing entries.
  return { id: defaultLanguage, locale: { lang: {} } }
}

// anchored per candidate tag: `^en$` must not match `en_gb`, or every English
// region would collapse into en_us before its own locale gets a chance
function buildMatchers (langs: Language[]) {
  const res: Matchers = []
  for (const l of langs || []) {
    if (!l || !l.id || !l.match) {
      continue
    }
    try {
      res.push([l.id, new RegExp(`^(?:${l.match})$`)])
    } catch (e) {
      // a broken pattern in a locale pack must not take the whole startup
      // down, it only makes that one language unreachable by detection
    }
  }
  return res
}

// Honor an explicit script before the region, e.g. traditional Chinese in CN.
function candidates (tag: string) {
  const parts = tag.split(/[-_]/).filter(Boolean)
  const lang = parts[0]
  let script = ''
  let region = ''
  for (const p of parts.slice(1)) {
    if (!script && p.length === 4 && /^[a-z]+$/.test(p)) {
      script = p
    } else if (!region && /^([a-z]{2}|\d{3})$/.test(p)) {
      region = p
    }
  }
  const res = []
  // bare `zh` means mainland by convention, and the zh_cn pattern only lists
  // regions, so the region has to be filled in before matching
  if (lang === 'zh' && !region && !script) {
    res.push('zh_cn')
  }
  // script subtags are what Firefox sends where Chrome sends a region
  // (zh-Hant-TW vs zh-TW); the locale pack has no zh_hant id, map it by hand
  if (script === 'hans') {
    res.push(`${lang}_cn`)
  } else if (script === 'hant') {
    res.push(`${lang}_tw`)
  }
  if (script) {
    res.push(`${lang}_${script}`)
  }
  if (region) {
    res.push(`${lang}_${region}`)
  }
  res.push(lang)
  return [...new Set(res)]
}

function matchLocale (matchers: Matchers, tag: string) {
  for (const [id, re] of matchers) {
    if (re.test(tag)) {
      return id
    }
  }
  return ''
}

/**
 * @param {string|string[]} preferences navigator.languages (ordered), or a
 * single tag such as navigator.language
 * @param {Array<{id: string, match: string}>} langs locale index
 * @returns {string} electerm locale id, e.g. 'zh_cn'
 */
export function detectLanguage (preferences: string | readonly string[], langs: Language[]) {
  const list = (Array.isArray(preferences) ? preferences : [preferences])
    .filter(d => typeof d === 'string')
    .map(d => d.trim().toLowerCase())
    .filter(Boolean)
  const matchers = buildMatchers(langs)
  for (const tag of list) {
    for (const candidate of candidates(tag)) {
      const id = matchLocale(matchers, candidate)
      if (id) {
        return id
      }
    }
    const language = tag.split(/[-_]/, 1)[0]
    const fallback = matchers.find(([id]) => id.split('_', 1)[0] === language)
    if (fallback) return fallback[0]
  }
  return defaultLanguage
}
