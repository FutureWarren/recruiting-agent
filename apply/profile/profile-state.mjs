// Contract copied from orbit-extension-relay extension/autofill-profile-state.mjs; keep both copies aligned.
// Shared Chrome-local profile contract. No network or account credentials.
export const AUTOFILL_PROFILE_KEY = 'orbitAutofillProfileV1'
// Device-only fields are excluded from the currently supported account schemas.
const deviceFieldLimits = {
  middleName: 100, preferredName: 100, phoneExtension: 16,
  addressLine1: 200, addressLine2: 200, postalCode: 24, currentEmployer: 160, currentJobTitle: 160, applicationNotes: 3000,
  gpa: 8, gpaScale: 8,
  // Work eligibility, asked once like other application facts.
  workAuthorizedUS: 3, needsSponsorship: 3, usCitizenOrPR: 3, citizenship: 100, over18: 3
}
export const DEVICE_ONLY_FIELDS = Object.freeze(Object.keys(deviceFieldLimits))
export const AUTOFILL_FIELD_LIMITS = Object.freeze({
  firstName: 100, lastName: 100, email: 254, phone: 80, city: 100,
  school: 150, major: 150, graduationYear: 4, linkedin: 500, github: 500, portfolio: 500,
  degree: 100, country: 100, state: 100, ...deviceFieldLimits
})
export const AUTOFILL_FIELDS = Object.freeze(Object.keys(AUTOFILL_FIELD_LIMITS))

export function normalizeAutofillProfile(input) {
  if (input === undefined) input = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Application details must be an object.')
  const output = {}
  for (const field of AUTOFILL_FIELDS) {
    const value = Object.hasOwn(input, field) ? input[field] : ''
    if (typeof value !== 'string') throw new TypeError('Application details must contain text fields only.')
    if (value.length > AUTOFILL_FIELD_LIMITS[field]) throw new RangeError('An application detail is too long. Please shorten it.')
    output[field] = value.trim()
  }
  return output
}

export function validateAutofillProfile(input) {
  const profile = normalizeAutofillProfile(input)
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) throw new TypeError('Enter a valid email address.')
  if (profile.graduationYear && !/^\d{4}$/.test(profile.graduationYear)) throw new TypeError('Use four digits for your graduation year.')
  // The GPA exactly as the person states it; Orbit never converts it.
  for (const field of ['gpa', 'gpaScale']) {
    if (profile[field] && !/^\d{1,3}(?:\.\d{1,3})?$/.test(profile[field])) throw new TypeError('Enter your GPA and its scale as numbers, for example 3.8 and 4.0.')
  }
  if (profile.gpa && profile.gpaScale && Number(profile.gpa) > Number(profile.gpaScale)) throw new TypeError('Your GPA is higher than its scale. Check both numbers.')
  for (const field of ['workAuthorizedUS', 'needsSponsorship', 'usCitizenOrPR', 'over18']) {
    if (profile[field] && !['yes', 'no'].includes(profile[field])) throw new TypeError('Choose Yes or No for each work eligibility question.')
  }
  for (const field of ['linkedin', 'github', 'portfolio']) {
    if (!profile[field]) continue
    let url
    try { url = new URL(profile[field]) } catch { throw new TypeError('Use a complete https:// link for your profiles and website.') }
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new TypeError('Use a complete https:// link without embedded credentials.')
  }
  return profile
}

export function profileFingerprint(profile) {
  // Used only inside the extension to detect another open editor's changes.
  // Not transmitted, logged, or used as an authentication token.
  try { return JSON.stringify(normalizeAutofillProfile(profile)) }
  catch { return 'invalid:' + JSON.stringify(profile) }
}

export const AUTOFILL_FIELD_LABELS = Object.freeze({
  firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone', city: 'City',
  school: 'School', major: 'Major', graduationYear: 'Graduation year', linkedin: 'LinkedIn', github: 'GitHub', portfolio: 'Portfolio',
  degree: 'Degree', country: 'Country', state: 'State / province',
  middleName: 'Middle name', preferredName: 'Preferred first name', phoneExtension: 'Phone extension',
  addressLine1: 'Street address', addressLine2: 'Apartment, suite or unit', postalCode: 'Postal code',
  currentEmployer: 'Current employer', currentJobTitle: 'Current job title', applicationNotes: 'Writing notes',
  gpa: 'GPA', gpaScale: 'GPA scale', languages: 'Languages',
  workAuthorizedUS: 'US work authorization', needsSponsorship: 'Visa sponsorship', usCitizenOrPR: 'US citizen or permanent resident',
  citizenship: 'Citizenship', over18: '18 or older'
})

/**
 * Suggestions from the account resume only fill blanks in the editor. An
 * existing answer is never replaced; differing values are listed for review.
 * Unknown keys, non-strings and over-long values are dropped.
 */
export function mergeResumeSuggestion(current, suggestion) {
  const next = { ...current }, added = [], kept = []
  const source = suggestion && typeof suggestion === 'object' && !Array.isArray(suggestion) ? suggestion : {}
  for (const field of AUTOFILL_FIELDS) {
    if (field === 'applicationNotes') continue
    const value = typeof source[field] === 'string' ? source[field].trim() : ''
    if (!value || value.length > AUTOFILL_FIELD_LIMITS[field]) continue
    const existing = typeof current[field] === 'string' ? current[field].trim() : ''
    if (!existing) { next[field] = value; added.push(field) }
    else if (existing.toLowerCase() !== value.toLowerCase()) kept.push(field)
  }
  return { next, added, kept }
}
