import { AUTOFILL_FIELDS, validateAutofillProfile } from './autofill-profile-state.mjs'
import { normalizeAutopilotDetails } from './autopilot-details.mjs'
import { LANGUAGE_SKILLS, normalizeLanguages } from './languages-store.mjs'

// This is an interchange file selected by the person, not an account sync.
// Never replace a value already present in the editor.
export function previewProfileImport(text, current, currentLanguages, currentDetails) {
  if (typeof text !== 'string' || text.length > 1_000_000) throw new Error('Choose an Orbit profile file under 1 million characters.')
  let file
  try { file = JSON.parse(text) }
  catch {
    if (text.length > 100_000) throw new Error('Choose a valid Orbit profile or a legacy profile under 100 KB.')
    throw new Error('This is not a valid JSON file.')
  }
  if (file?.version === 1 && text.length > 100_000) throw new Error('Choose a legacy Orbit profile file under 100 KB.')
  if (!file || typeof file !== 'object' || Array.isArray(file) || file.format !== 'orbit-application-profile' || !(file.version === 1 || (file.version === 2 && file.details && typeof file.details === 'object' && !Array.isArray(file.details))) ||
      Object.keys(file).some(key => !(file.version === 2 ? ['format', 'version', 'profile', 'languages', 'details'] : ['format', 'version', 'profile', 'languages']).includes(key)) ||
      !file.profile || typeof file.profile !== 'object' || Array.isArray(file.profile)) throw new Error('Choose a supported Orbit application profile file.')
  if (file.version === 2 && !currentDetails) throw new Error('Import this file in your full application profile to review its preferences.')
  const fields = Object.keys(file.profile)
  if (fields.some(field => !AUTOFILL_FIELDS.includes(field) || typeof file.profile[field] !== 'string')) throw new Error('This profile contains an unsupported field.')
  const supplied = validateAutofillProfile(file.profile)
  const next = { ...current }, added = [], kept = []
  for (const field of fields) {
    if (!supplied[field]) continue
    if (!String(current[field] || '').trim()) { next[field] = supplied[field]; added.push(field) }
    else if (String(current[field]).trim() !== supplied[field]) kept.push(field)
  }
  validateAutofillProfile(next)
  let languages = null, languagesKept = false, conflictingLanguages = null
  if (Object.hasOwn(file, 'languages')) {
    if (!Array.isArray(file.languages) || file.languages.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
        typeof row.language !== 'string' || typeof row.fluent !== 'boolean' ||
        Object.keys(row).some(key => !['language', 'fluent', 'nameAlias', 'overall', 'coarseFluent', ...LANGUAGE_SKILLS].includes(key)) ||
        (Object.hasOwn(row, 'coarseFluent') && typeof row.coarseFluent !== 'boolean') ||
        ['overall', 'nameAlias'].some(key => Object.hasOwn(row, key) && typeof row[key] !== 'string') ||
        LANGUAGE_SKILLS.some(skill => typeof row[skill] !== 'string'))) throw new Error('This profile contains invalid languages.')
    const incoming = normalizeLanguages(file.languages)
    if (incoming.length && currentLanguages.length) { languagesKept = true; conflictingLanguages = incoming }
    else if (incoming.length) languages = incoming
  }
  let details = currentDetails
  const detailsKept = []
  if (file.version === 2) {
    const incoming = normalizeAutopilotDetails(file.details)
    if (Object.keys(file.details).some(key => !Object.hasOwn(incoming, key))) throw new Error('This profile contains an unsupported preference.')
    details = normalizeAutopilotDetails(currentDetails)
    for (const [key, value] of Object.entries(incoming)) {
      if (key === 'reviewed' || !value.length) continue
      if (!details[key].length) details[key] = value
      else if (['exactAnswers', 'workExperience', 'workPermissions'].includes(key)) {
        const fields = { exactAnswers: ['employer', 'question'], workExperience: ['employer', 'title', 'startDate'], workPermissions: ['country'] }[key]
        const identity = row => JSON.stringify(fields.map(field => String(row[field]).trim().replace(/\s+/g, ' ').toLowerCase()))
        const existing = new Map(details[key].map(row => [identity(row), row]))
        for (const row of value) {
          const previous = existing.get(identity(row))
          if (!previous) { details[key].push(row); existing.set(identity(row), row) }
          else if (JSON.stringify(previous) !== JSON.stringify(row) && !detailsKept.includes(key)) detailsKept.push(key)
        }
      } else if (JSON.stringify(details[key]) !== JSON.stringify(value)) detailsKept.push(key)
    }
    details = normalizeAutopilotDetails(details)
  }
  return { next, added, kept, languages, languagesKept, conflictingLanguages, supplied, details, detailsKept }
}

export function exportProfile(profile, languages, details) {
  const data = JSON.stringify({ format: 'orbit-application-profile', version: 2,
    profile: validateAutofillProfile(profile), languages: normalizeLanguages(languages), details: normalizeAutopilotDetails(details) })
  return data
}
