// The person's languages, kept in Chrome on this device. Each level is the one
// the person chose; a page's option is chosen only when it clearly says the
// same thing (see the language pass in autofill-engine.mjs).
export const LANGUAGES_KEY = 'orbitAutofillLanguagesV1'
export const MAX_LANGUAGES = 6
export const LANGUAGE_SKILLS = Object.freeze(['comprehension', 'reading', 'speaking', 'writing'])
export const LANGUAGE_SKILL_LABELS = Object.freeze({ comprehension: 'Comprehension', reading: 'Reading', speaking: 'Speaking', writing: 'Writing' })
export const LANGUAGE_LEVELS = Object.freeze(['native', 'fluent', 'advanced', 'intermediate', 'basic'])
export const LANGUAGE_LEVEL_LABELS = Object.freeze({ native: 'Native or bilingual', fluent: 'Fluent', advanced: 'Advanced', intermediate: 'Intermediate', basic: 'Basic' })

// Empty rows are dropped; anything else invalid is refused with a message the
// editor can show.
export function normalizeLanguages(input) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) throw new TypeError('Languages must be a list.')
  const output = [], seen = new Set()
  for (const item of input) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('Each language needs a name.')
    const language = String(item.language ?? '').replace(/\s+/g, ' ').trim()
    const levels = Object.fromEntries(LANGUAGE_SKILLS.map(skill => [skill, item[skill] ?? '']))
    const nameAlias = String(item.nameAlias ?? '').replace(/\s+/g, ' ').trim()
    if (nameAlias.length > 60) throw new RangeError('The alternate language name is too long.')
    const overall = item.overall || ''
    if (overall && !LANGUAGE_LEVELS.includes(overall)) throw new TypeError('Choose the overall level from its list.')
    if (!language) {
      if (nameAlias || overall || item.coarseFluent === true || item.fluent === true || Object.values(levels).some(Boolean)) throw new TypeError('Add the language name, or remove that row.')
      continue
    }
    if (language.length > 60) throw new RangeError('A language name is too long. Use its usual name, for example Mandarin.')
    if (seen.has(language.toLowerCase())) throw new TypeError(`${language} is listed twice.`)
    seen.add(language.toLowerCase())
    for (const level of Object.values(levels)) {
      if (level !== '' && !LANGUAGE_LEVELS.includes(level)) throw new TypeError('Choose each level from its list.')
    }
    output.push({ language, fluent: item.fluent === true, ...levels, ...(nameAlias && { nameAlias }), ...(overall && { overall }), ...(item.coarseFluent === true && { coarseFluent: true }) })
  }
  if (output.length > MAX_LANGUAGES) throw new RangeError(`Save up to ${MAX_LANGUAGES} languages.`)
  return output
}

export async function readLanguages(storage) {
  try { return normalizeLanguages((await storage.get(LANGUAGES_KEY))[LANGUAGES_KEY]) }
  catch { return [] }
}
