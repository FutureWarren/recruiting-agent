// Opt-in AI matching for questions Orbit does not recognize. Only the visible
// question text, the kind of control and its listed choices are sent, to
// Orbit's server, which answers with the profile fact each question asks for
// (or none). Values, the profile, saved answers, the page address and anything
// sensitive never leave the device; the page is then filled locally with the
// same strict matching as every other field.
// The server's answer when the account's plan does not include Autopilot.
export const AUTOPILOT_PLAN_REQUIRED = 'autopilot_plan_required'
export function autopilotPlanRequired() {
  return Object.assign(new Error('Autopilot is part of Orbit paid plans. Copilot still fills each page for free.'), { code: AUTOPILOT_PLAN_REQUIRED })
}
// The server's answer when the account used up its Apply AI requests for the
// day (a UTC day). Any other 429 is a short rate limit, not this.
export const AI_DAILY_LIMIT = 'account_daily_limit'
export const AI_DAILY_LIMIT_KEY = 'orbitAiDailyLimitV1'
export const nextUtcDay = now => (Math.floor(now / 86_400_000) + 1) * 86_400_000
export async function dailyLimitError(response, now = Date.now()) {
  if (response.status !== 429) return null
  let body = null
  try { body = await response.json() } catch { /* Not Orbit's typed answer. */ }
  if (body?.code !== AI_DAILY_LIMIT) return null
  return Object.assign(new Error('Daily AI limit reached.'), { code: AI_DAILY_LIMIT, resetAt: nextUtcDay(now) })
}
// What the panel and the queue say, or '' once the limit has reset.
export function dailyLimitNotice(saved, now = Date.now()) {
  if (!Number.isFinite(saved?.resetAt) || saved.resetAt <= now) return ''
  const time = new Date(saved.resetAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return 'Daily AI limit reached. It resets at ' + time + '. Orbit still fills what your saved profile answers.'
}
export const AI_MATCHING_KEY = 'orbitAiMatchingV1'
export const AI_MATCH_CACHE_KEY = 'orbitAiMatchCacheV1'
export const INSTALL_ID_KEY = 'orbitInstallIdV1'
const CACHE_LIMIT = 500
// Profile facts a question may be matched to. Nothing else is ever filled this way.
export const MATCHABLE_FIELDS = Object.freeze([
  'firstName', 'middleName', 'lastName', 'preferredName', 'fullName', 'email', 'phone', 'phoneExtension',
  'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'country',
  'school', 'degree', 'major', 'graduationYear', 'gpa', 'gpaScale', 'linkedin', 'github', 'portfolio'
])
const KINDS = new Set(['text', 'select', 'radio', 'button', 'prompt'])

// What may be sent for one question: bounded, text only.
export function questionForMatching(question) {
  if (!question || typeof question.id !== 'string' || !/^q\d{1,2}$/.test(question.id) || !KINDS.has(question.kind)) return null
  const label = String(question.label || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!label) return null
  const options = Array.isArray(question.options) ? question.options.map(option => String(option || '').replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean).slice(0, 40) : []
  return { id: question.id, label, kind: question.kind, ...(options.length ? { options } : {}) }
}

async function digest(question) {
  const text = [question.label.toLowerCase(), question.kind, ...(question.options || []).map(option => option.toLowerCase())].join('\u0001')
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

// A random id for this installation, sent only for the server's rate limits.
export async function installId(storage) {
  const saved = (await storage.get(INSTALL_ID_KEY))[INSTALL_ID_KEY]
  if (typeof saved === 'string' && /^[0-9a-f-]{36}$/.test(saved)) return saved
  const id = crypto.randomUUID()
  await storage.set({ [INSTALL_ID_KEY]: id })
  return id
}

// Orbit's server over HTTPS, or a local test server on this computer. An
// origin ending in .invalid (developer checkouts) means not in this build.
export const serviceOrigin = origin => typeof origin === 'string' && !/\.invalid$/.test(origin) &&
  (/^https:\/\/[^/]+$/.test(origin) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin))

// The HTTP client. An origin ending in .invalid (developer checkouts) means
// the feature is not available in this build.
export function createQuestionMatcher({ origin, storage, fetch = (...args) => globalThis.fetch(...args), timeoutMs = 12000, getAuthorization, isAuthorizationCurrent }) {
  return async questions => {
    if (!serviceOrigin(origin)) throw new Error('AI matching is not available in this build.')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const authorization = getAuthorization ? await getAuthorization() : null
      const response = await fetch(origin + '/api/apply/match-questions', {
        method: 'POST', credentials: 'omit', signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-orbit-install': await installId(storage), ...(authorization ? { authorization: 'Bearer ' + authorization } : {}) },
        body: JSON.stringify({ version: 1, questions })
      })
      // Autopilot's AI is a paid-plan feature; Copilot's rule-based fill stays free.
      if (response.status === 402) throw autopilotPlanRequired()
      if ([401, 403, 410].includes(response.status)) throw new Error('Connect your Orbit account to use AI matching.')
      const limited = await dailyLimitError(response)
      if (limited) throw limited
      if (!response.ok) throw new Error('AI matching answered ' + response.status)
      const body = await response.json()
      if (authorization && isAuthorizationCurrent && !await isAuthorizationCurrent(authorization)) throw new Error('Your Orbit account changed. Run AI matching again after reconnecting.')
      return (Array.isArray(body?.answers) ? body.answers : [])
        .filter(answer => typeof answer?.id === 'string' && (answer.field === null || MATCHABLE_FIELDS.includes(answer.field)))
        .map(answer => ({ id: answer.id, field: answer.field }))
    } finally { clearTimeout(timer) }
  }
}

// Questions answered before (found or not found) are not sent again. Returns
// [{ id, field }] for the questions that ask for a profile fact.
export async function matchQuestions(storage, matcher, questions) {
  const ready = questions.map(questionForMatching).filter(Boolean).slice(0, 25)
  if (!ready.length) return []
  const cache = { ...((await storage.get(AI_MATCH_CACHE_KEY))[AI_MATCH_CACHE_KEY] || {}) }
  const keyed = await Promise.all(ready.map(async question => ({ question, key: await digest(question) })))
  const misses = keyed.filter(({ key }) => !Object.hasOwn(cache, key))
  if (misses.length) {
    const answers = await matcher(misses.map(({ question }) => question))
    for (const { question, key } of misses) {
      const answer = answers.find(item => item.id === question.id)
      cache[key] = answer && MATCHABLE_FIELDS.includes(answer.field) ? answer.field : null
    }
    const keys = Object.keys(cache)
    for (const key of keys.slice(0, Math.max(0, keys.length - CACHE_LIMIT))) delete cache[key]
    await storage.set({ [AI_MATCH_CACHE_KEY]: cache })
  }
  return keyed.filter(({ key }) => cache[key]).map(({ question, key }) => ({ id: question.id, field: cache[key] }))
}
