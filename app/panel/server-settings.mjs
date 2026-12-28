// Words and waiting times Orbit's website can change without a new version of
// this extension: plain text and numbers only, never code, and never a rule
// about what Orbit may do. Every name is known here, every text has a longest
// length and every number a smallest and largest value; anything else is left
// out. Without the website, or with a broken file, the built-in ones apply.
export const SERVER_SETTINGS_KEY = 'orbitServerSettingsV1'
export const SERVER_SETTINGS_PATH = '/app/extension-settings.json'
const FRESH_MS = 10 * 60_000, LARGEST = 40_000

// name: [built in, smallest, largest]
export const LIMITS = Object.freeze({
  waitingMs: [90_000, 30_000, 600_000],
  loadMs: [120_000, 30_000, 600_000],
  sameStepMs: [30_000, 10_000, 180_000],
  drawMs: [20_000, 5_000, 90_000],
  maxPages: [50, 10, 100]
})
// How the card and the lists say things. {n} is the number of questions.
export const WORDS = Object.freeze({
  oneDraft: 'Check the AI draft', manyDrafts: 'Check {n} AI drafts', addResume: 'Add your resume',
  oneQuestion: 'One question for you', manyQuestions: '{n} questions for you',
  idNumbers: 'Orbit never enters ID numbers.', answerHere: 'Answer here. Orbit continues on its own after that.',
  readFirst: 'Check this on the page, then choose Continue.', checkPage: 'Check this page', checkPageText: 'Check this page, then choose Continue.',
  working: 'Orbit is filling this in', workingText: 'You can keep working. Orbit tells you here when it needs you.',
  ready: 'Ready for you', readyText: 'Orbit filled this in. Check it, then submit it yourself.'
})
const REASONS = ['login', 'register', 'login_failed', 'account_create', 'account_verify', 'away', 'captcha', 'unreadable', 'no_forward']
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const text = (value, max) => typeof value === 'string' && value.trim() && value.trim().length <= max ? value.replace(/\s+/g, ' ').trim() : ''

export function parseSettings(raw) {
  const source = record(raw), words = {}, stops = {}, limits = {}
  if (source.version !== 1) return { words, stops, limits }
  for (const name of Object.keys(WORDS)) {
    const value = text(record(source.words)[name], 200)
    if (value && value.includes('{n}') === WORDS[name].includes('{n}')) words[name] = value
  }
  for (const why of REASONS) {
    const stop = record(record(source.stops)[why]), title = text(stop.title, 80), body = text(stop.text, 400)
    if (title && body) stops[why] = { title, text: body }
  }
  for (const [name, [, least, most]] of Object.entries(LIMITS)) {
    const value = record(source.limits)[name]
    if (Number.isInteger(value) && value >= least && value <= most) limits[name] = value
  }
  return { words, stops, limits }
}

let current = parseSettings(null)
export function applySettings(raw) { current = parseSettings(raw) }
export const word = (name, n) => (current.words[name] || WORDS[name]).replace('{n}', String(n ?? ''))
export const stopWords = why => Object.hasOwn(current.stops, why || '') ? current.stops[why] : null
export const limit = name => current.limits[name] ?? LIMITS[name][0]

// Reads the website's file at most every ten minutes. Never throws, and never
// keeps an application waiting for longer than the saved copy takes to load.
export function createServerSettings({ storage, origin, fetch = (...args) => globalThis.fetch(...args), now = Date.now, timeoutMs = 8000 }) {
  let saved = null, reading = null
  async function read() {
    try {
      const response = await fetch(origin + SERVER_SETTINGS_PATH, { credentials: 'omit', cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
      const body = response.ok ? await response.text() : ''
      if (body && body.length <= LARGEST) {
        const settings = JSON.parse(body)
        if (settings?.version === 1) { saved = { at: now(), settings }; applySettings(settings); await storage.set({ [SERVER_SETTINGS_KEY]: saved }); return }
      }
    } catch { /* The last good copy, or the built-in words, stay. */ }
    saved = { at: now(), settings: saved?.settings ?? null }
  }
  return {
    async load() {
      if (!saved) {
        saved = record(await Promise.resolve(storage.get(SERVER_SETTINGS_KEY)).then(found => found?.[SERVER_SETTINGS_KEY]).catch(() => null))
        applySettings(saved.settings)
      }
      if (origin && !reading && !(now() - (saved.at || 0) < FRESH_MS)) reading = read().finally(() => { reading = null })
      return reading
    }
  }
}
