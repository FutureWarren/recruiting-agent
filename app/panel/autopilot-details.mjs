import { normalizeWorkExperience } from './resume-experience.mjs'

export const AUTOPILOT_DETAILS_KEY = 'orbitAutopilotDetailsV1'
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const DETAIL_FIELDS = ['graduationMonth', 'workLocations', 'workMode', 'availableFrom', 'availableUntil', 'hoursPerWeek', 'citizenshipCountries', 'permanentResidenceCountries', 'finraLicense', 'felonyConviction', 'everArrested']
export const comparable = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
function text(value, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string' || value.length > max) throw new TypeError('A profile answer is too long or has an unsupported format.')
  return value.trim()
}
function date(value) {
  const result = text(value, 10)
  if (result && (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(Date.parse(result)) || new Date(result).toISOString().slice(0, 10) !== result)) throw new Error('Choose a valid availability date.')
  return result
}
function number(value, max, label) {
  const result = text(value, 3)
  if (result && (!/^\d+$/.test(result) || Number(result) < 1 || Number(result) > max)) throw new Error(`Enter a ${label} from 1 to ${max}.`)
  return result ? String(Number(result)) : ''
}
function list(value, max) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) throw new Error(`Use up to ${max} entries in each list.`)
  return value
}
function uniqueNames(lines) {
  const names = new Map()
  for (const line of lines) {
    const name = text(line, 160)
    if (name && !names.has(comparable(name))) names.set(comparable(name), name)
  }
  return [...names.values()]
}
// Working in a country other than the United States, whose answers are the
// profile's own two. One row a country, two separate answers, nothing guessed.
export const WORK_COUNTRIES = Object.freeze(['Argentina', 'Australia', 'Austria', 'Belgium', 'Brazil', 'Canada', 'Chile', 'China', 'Colombia', 'Czech Republic', 'Denmark', 'Finland', 'France', 'Germany', 'Hong Kong', 'Hungary', 'India', 'Indonesia', 'Ireland', 'Israel', 'Italy', 'Japan', 'Luxembourg', 'Macau', 'Malaysia', 'Mexico', 'Netherlands', 'New Zealand', 'Norway', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Saudi Arabia', 'Singapore', 'South Africa', 'South Korea', 'Spain', 'Sweden', 'Switzerland', 'Taiwan', 'Thailand', 'Turkey', 'United Arab Emirates', 'United Kingdom', 'Vietnam'])
export function normalizeWorkPermissions(input) {
  const rows = []
  for (const raw of list(input, WORK_COUNTRIES.length)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Each work permission needs a country.')
    const name = text(raw.country, 100), authorized = text(raw.authorized, 3), sponsorship = text(raw.sponsorship, 3)
    if (!name && !authorized && !sponsorship) continue
    const country = WORK_COUNTRIES.find(item => comparable(item) === comparable(name))
    if (!country) throw new Error('Choose a country for each work permission.')
    if ([authorized, sponsorship].some(answer => !['', 'yes', 'no'].includes(answer))) throw new Error('Choose Yes or No for each work permission.')
    if (rows.some(row => row.country === country)) throw new Error(`${country} is listed twice under work permission.`)
    rows.push({ country, authorized, sponsorship })
  }
  return rows
}
export function normalizeAutopilotDetails(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Application preferences must be an object.')
  const workMode = text(input.workMode, 12)
  if (!['', 'remote', 'hybrid', 'onsite', 'any'].includes(workMode)) throw new Error('Choose a work arrangement from the list.')
  const availableFrom = date(input.availableFrom), availableUntil = date(input.availableUntil)
  if (availableFrom && availableUntil && availableUntil < availableFrom) throw new Error('Your last available date must follow your start date.')
  const seen = new Set()
  const exactAnswers = []
  for (const raw of list(input.exactAnswers, 100)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Each saved answer needs a question.')
    const question = text(raw.question, 3000), answer = text(raw.answer, 1000), employer = text(raw.employer, 160)
    if (!answer) continue
    if (!question) throw new Error('Enter the complete question for each reusable answer.')
    const key = JSON.stringify([comparable(employer), comparable(question)])
    if (seen.has(key)) throw new Error('The same question is listed twice for this employer.')
    seen.add(key)
    exactAnswers.push({ question, answer, employer })
  }
  const yesNo = value => { const answer = text(value, 3); if (answer && !['yes','no'].includes(answer)) throw new Error('Choose Yes or No for each background answer.'); return answer }
  return { citizenshipCountries: text(input.citizenshipCountries, 2000), permanentResidenceCountries: text(input.permanentResidenceCountries, 2000),
    finraLicense: yesNo(input.finraLicense), felonyConviction: yesNo(input.felonyConviction), everArrested: yesNo(input.everArrested), graduationMonth: number(input.graduationMonth, 12, 'month'), workMode,
    workLocations: uniqueNames(text(input.workLocations, 4000).split(/\r?\n/)).join('\n'),
    availableFrom, availableUntil, hoursPerWeek: number(input.hoursPerWeek, 168, 'number of hours'),
    preferredTeams: uniqueNames(list(input.preferredTeams, 50)), exactAnswers, workPermissions: normalizeWorkPermissions(input.workPermissions),
    workExperience: normalizeWorkExperience(input.workExperience ?? []), reviewed: input.reviewed === true }
}
export async function readAutopilotDetails(storage) {
  return normalizeAutopilotDetails((await storage.get(AUTOPILOT_DETAILS_KEY))[AUTOPILOT_DETAILS_KEY])
}
export function profileReadiness(profile = {}, details = {}, hasResume = false) {
  const missing = []
  for (const [key, label] of Object.entries({ firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone number', city: 'Current city',
    workAuthorizedUS: 'US work authorization', needsSponsorship: 'US visa sponsorship' })) {
    if (!String(profile[key] ?? '').trim()) missing.push(label)
  }
  if (!details.workLocations?.trim()) missing.push('Preferred work cities')
  if (!hasResume) missing.push('Selected resume')
  if (!details.reviewed) missing.push('Save your reviewed profile')
  return { ready: !missing.length, missing }
}

// An answer about the employer is tied to that employer, even if a legacy
// profile saved it without a company and different boards use the same words.
export function employerRelativeQuestion(wording) {
  return /\b(?:this|our|the) (?:company|organi[sz]ation|employer|firm|group|bank)\b|\b(?:work(?:ed|ing)?|employ(?:ed|ment)|intern(?:ed)?) (?:with|for|at|by) us\b|\b(?:work(?:ed|ing)?|employed) here\b|\b(?:current|former|previous|prior) (?:employee|employment|contractor)\b|\b(?:applied|worked|been employed|been an? employee) (?:with|for|at|by|of)\b/.test(wording)
}
function companyName(text) {
  return comparable(text).normalize('NFKC').replace(/['’]/g, '').replace(/[^\p{L}\p{N}&]+/gu, ' ').trim()
}
function sameEmployer(one, two) {
  const a = companyName(one), b = companyName(two)
  if (!a || !b) return false
  if (a === b) return true
  const suffix = / (?:incorporated|inc|corporation|corp|llc|limited|ltd)$/
  // A board often uses the brand without its corporate suffix. Two different
  // legal designations, subsidiaries and similar names do not establish a match.
  return a.replace(suffix, '') === b || b.replace(suffix, '') === a
}
export function reviewedEmploymentAnswer(details, question, employer, currentEmployer = '') {
  if (details?.reviewed !== true || !employer) return ''
  const wording = comparable(question).replace(/[?*.]+$/, '').trim()
  const match = /^(?:have you (?:ever |previously )?(?:worked (?:at|for)|been employed (?:at|by))|did you (?:previously )?work (?:for|at)|were you (?:ever |previously )?employed (?:at|by)) (.+?)(?: before)?$/.exec(wording)
  if (!match) return ''
  const generic = /^(?:us|(?:this|our|the) (?:company|employer|firm|organi[sz]ation))$/.test(match[1])
  if (!generic && !sameEmployer(match[1], employer)) return ''
  const target = generic ? employer : match[1]
  const positions = (details.workExperience || []).filter(row => row.title && row.employer &&
    !/\b(?:contractor|freelanc(?:e|er)|external consultant|agency placement)\b/i.test(row.title)).map(row => row.employer)
  return [currentEmployer, ...positions].some(name => sameEmployer(name, employer) && sameEmployer(name, target)) ? 'Yes' : ''
}

// Exact wording preserves dates, qualifiers and the polarity of a legal question.
export function exactProfileAnswer(details, question, employer = '') {
  const wording = comparable(question), scope = comparable(employer)
  if (!wording) return ''
  // A long question can reach Orbit's queue shortened, ending in an ellipsis:
  // that saved wording matches the full question it begins.
  const matches = row => {
    const saved = comparable(row.question)
    // Orbit 0.11.12 and earlier could cut it at 120 characters without one.
    return saved === wording || saved.length >= 60 && saved.endsWith('…') && wording.startsWith(saved.slice(0, -1).trimEnd()) ||
      saved.length >= 118 && saved.length <= 120 && wording.startsWith(saved)
  }
  const answers = (details?.exactAnswers || []).filter(matches)
  const scoped = scope && answers.find(row => comparable(row.employer) === scope)
  if (scoped) return scoped.answer
  if (employerRelativeQuestion(wording)) return ''
  return answers.find(row => !row.employer)?.answer || ''
}
const prompts = [
  ['graduationMonth', /^(?:what is your (?:expected )?graduation month|(?:what|which) month (?:will|do) you (?:expect to )?graduate|in (?:what|which) month (?:will|do) you (?:expect to )?graduate|(?:expected |anticipated )?graduation month|month of (?:expected )?graduation)$/],
  ['workLocations', /^(?:(?:what is your )?(?:preferred|desired) (?:work |office |job )?(?:location|city)|(?:(?:primary|first|secondary|second) )?(?:location|office) (?:of (?:interest|choice)|preference|choice)|(?:which|what) (?:office|city|location) (?:do|would) you prefer(?: to work in)?|(?:which|what) (?:office|location) are you applying (?:for|to)|(?:which|what) (?:\w+ ){0,3}(?:office|location)s? (?:are|would) you (?:be )?(?:most )?interested in(?: joining| working(?: in| at)?)?)$/],
  ['workMode', /^(?:(?:preferred|desired) work (?:arrangement|mode|setting)|what is your preferred work arrangement)$/],
  ['preferredTeams', /^(?:(?:preferred|desired) (?:team|department|business area)|which (?:team|department) (?:do|would) you prefer)$/],
  ['hoursPerWeek', /^(?:hours (?:available )?per week|(?:how many|number of) hours (?:per week|a week) (?:can|are) you (?:available to )?work)$/],
  ['availableFrom', /^(?:(?:earliest |available |preferred |desired |expected )?start date|date available(?: to start)?|when (?:can|could|would|will) you (?:be (?:able|available) to )?(?:start|begin)(?: work| working| a new (?:role|job|position)| (?:this|the|your|a) (?:role|job|position|internship))?|what is your (?:earliest )?(?:available |possible |potential |desired |preferred )?start date|(?:what is your )?availability to start|when are you (?:able|available) to start)$/],
  ['availableUntil', /^(?:last (?:available date|day available)|availability end date|available until)$/]
]
// "When are you graduating? Please list the full month and year": the saved
// month with the profile's graduation year, or the season it falls in.
const SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Fall', 'Fall', 'Fall', 'Winter']
function graduationDate(details, label, choices, facts) {
  if (!/\bgraduat\w*\b/.test(label) || !/\b(?:month|season|term|semester|date)\b/.test(label) ||
      /\b(?:start|began|begin|enrol\w*|admission|high school)\b/.test(label)) return ''
  const month = Number(details?.graduationMonth), year = String(facts?.graduationYear || '').trim()
  if (!(month >= 1 && month <= 12) || !/^\d{4}$/.test(year)) return ''
  const name = MONTHS[month - 1], mm = String(month).padStart(2, '0')
  const candidates = [`${name} ${year}`, `${name.slice(0, 3)} ${year}`, `${mm}/${year}`, `${SEASONS[month - 1]} ${year}`]
  // "Your intended graduation month for the degree you are pursuing": a list of months.
  if (/\bmonth\b/.test(label) && !/\byear\b/.test(label)) candidates.push(name, name.slice(0, 3), mm, String(month))
  if (!choices.length) return /\bseason|term|semester\b/.test(label) ? '' : /\bmonth\b/.test(label) && !/\byear\b/.test(label) ? name : `${name} ${year}`
  for (const value of candidates) {
    const option = choices.find(choice => typeof choice === 'string' && comparable(choice) === comparable(value))
    if (option) return option
  }
  return ''
}
// "Are you graduating in Spring 2027?", "Will you graduate between December
// 2028 and June 2029?": Yes or No by the saved month and year. When the
// question asks more ("enrolled in a master's program with graduation in ..."),
// only a sure No is an answer. Each date: [surely from, to, possibly from, to].
const SPANS = { spring: [3, 5, 1, 6], summer: [6, 8, 5, 9], fall: [9, 12, 8, 12], autumn: [9, 12, 8, 12] }
const PLAIN_ASK = /^(?:are|you|will|be|do|is|your|expect\w*|plan\w*|anticipat\w*|intend\w*|to|on|track|the|an?|with|currently)$/
function graduationWithin(details, label, choices, facts, kind) {
  // Not read yet: a list worth reading for this.
  if (!choices.length && ['select', 'listbox'].includes(kind)) choices = ['Yes', 'No']
  const yes = choices.filter(choice => /^yes\b/i.test(choice)), no = choices.filter(choice => /^no\b/i.test(choice))
  const month = Number(details?.graduationMonth), year = Number(facts?.graduationYear)
  if (yes.length !== 1 || no.length !== 1 || !(month >= 1 && month <= 12) || !(year > 1900)) return ''
  const dates = [], at = (y, m) => Number(y) * 12 + Number(m) - 1
  const text = label.replace(/['’]/g, '').replace(/\b(?:([a-z]{3,9})\.?(?: ?\/ ?([a-z]{3,9}))?(?: of)?,? ?)?((?:19|20)\d{2})\b/g, (whole, one, two, y) => {
    const spans = [one, two].filter(Boolean).map(name => {
      const index = MONTHS.findIndex(full => full.toLowerCase() === name || full.slice(0, 3).toLowerCase() === name || name === 'sept' && full === 'September')
      return SPANS[name] || (index >= 0 ? [index + 1, index + 1, index + 1, index + 1] : null)
    })
    if (one && !spans[0] && !two) { dates.push([at(y, 1), at(y, 12), at(y, 1), at(y, 12)]); return one + ' # ' }
    if (spans.some(span => !span)) return whole
    const [first, last] = spans.length ? [spans[0], spans.at(-1)] : [[1, 12, 1, 12], [1, 12, 1, 12]]
    dates.push([at(y, first[0]), at(y, last[1]), at(y, first[2]), at(y, last[3])])
    return ' # '
  }).replace(/\s+/g, ' ').trim()
  const match = /^([^#]*?)\bgraduat\w*(?: (?:date|year|month|term|semester))?((?: (?:is|be|set|for|in|on|or|after|from|between|by|before|during|within|the|no later than))*) #(?: ?(-|–|—|to|and|or|through|until) ?(#))?( or (?:later|after|beyond|earlier|before))?$/.exec(text)
  if (!match || dates.length !== (match[4] ? 2 : 1)) return ''
  const [, before, link, joined, second, open = ''] = match, now = at(year, month)
  const asked = before.replace(/\b(?:bachelors?|masters?|phd|mba|doctora\w*|associates?|undergraduate|graduate)(?: degree)? or (?:an? )?(?=(?:bachelor|master|phd|mba|doctora|associate|graduate|undergraduate))/g, '')
  if (/\b(?:or|not|never|without|unable)\b/.test(asked) || second && joined === 'or' || /\bafter\b.*\bbefore\b/.test(link)) return ''
  const [a, b] = [dates[0], dates.at(-1)]
  const late = /\bafter\b/.test(link) && !/\bor after\b/.test(link), early = /\bbefore\b/.test(link)
  const [sureFrom, sureTo, from, to] = late ? [b[3] + 1, Infinity, b[1] + 1, Infinity] : early ? [-Infinity, a[2] - 1, -Infinity, a[0] - 1]
    : / or (?:later|after|beyond)/.test(open) || /\bor after\b/.test(link) ? [a[0], Infinity, a[2], Infinity]
      : / or (?:earlier|before)/.test(open) || /\b(?:by|no later than)\b/.test(link) ? [-Infinity, b[1], -Infinity, b[3]] : [a[0], b[1], a[2], b[3]]
  if (now < from || now > to) return no[0]
  return now >= sureFrom && now <= sureTo && asked.split(' ').filter(Boolean).every(word => PLAIN_ASK.test(word)) ? yes[0] : ''
}
// A saved ISO date, written the way the field takes it.
function dateFor(iso, kind) {
  if (kind !== 'text' && kind !== 'essay') return iso
  const [y, m, d] = iso.split('-')
  return `${m}/${d}/${y}`
}
// Complete country lists are explicitly supplied by the person. No inference
// from their address, nationality on a resume, or an incomplete country list.
const countries = [
  ['united states','us','u s','usa','u s a','united states of america','american'],
  ['singapore','singaporean'], ['china','chinese','people s republic of china'],
  ['canada','canadian'], ['united kingdom','uk','u k','british'], ['india','indian'],
  ['australia','australian'], ['japan','japanese'], ['germany','german'],
  ['france','french'], ['ireland','irish'], ['new zealand','new zealander'],
  ['south korea','republic of korea','south korean'], ['switzerland','swiss'],
  ['netherlands','dutch'], ['mexico','mexican'], ['brazil','brazilian']
]
const countryKey = name => countries.find(group => group.includes(comparable(name).replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim()))?.[0] || ''
function membership(raw, country, allowNone = false) {
  const entries = String(raw || '').split(/[\n;,]+/).map(comparable).filter(Boolean)
  if (!entries.length) return ''
  if (allowNone && entries.length === 1 && entries[0] === 'none') return 'no'
  const known = entries.map(countryKey)
  if (known.includes(country)) return 'yes'
  return known.every(Boolean) ? 'no' : ''
}
export function confirmedBackgroundAnswer(details, question, choices = [], kind = '') {
  if (!details?.reviewed || !['select','listbox','radio','ariaRadio','text'].includes(kind)) return ''
  const label = comparable(question).replace(/[?*.]+$/g, '').trim()
  let answer = ''
  // A date limit, qualifier, waiver or explanation changes the question;
  // these intentionally anchored prompts cannot answer those variants.
  if (/^do you (?:currently )?hold (?:any |a )?finra licen[cs]es?$|^are you (?:currently )?finra licen[cs]ed$/.test(label)) answer = details.finraLicense
  else if (/^have you ever been convicted of a felony$/.test(label)) answer = details.felonyConviction
  else if (/^have you ever been arrested$/.test(label)) answer = details.everArrested
  else {
    const match = /^are you (?:currently )?(?:a |an )?(citizen(?: or (?:a )?permanent resident)?|permanent resident) (?:of|in) (?:the )?(.+)$/.exec(label)
      || /^are you (?:currently )?(?:a |an )?(.+?) (citizen(?: or (?:a )?permanent resident)?|permanent resident)$/.exec(label)?.map((x,i,a) => i === 1 ? a[2] : i === 2 ? a[1] : x)
    const country = match && countryKey(match[2])
    if (country) {
      const citizen = membership(details.citizenshipCountries, country)
      const resident = membership(details.permanentResidenceCountries, country, true)
      answer = match[1].includes('or') ? citizen === 'yes' || resident === 'yes' ? 'yes' : citizen === 'no' && resident === 'no' ? 'no' : ''
        : match[1] === 'citizen' ? citizen : resident
    }
  }
  if (!['yes','no'].includes(answer)) return ''
  if (!choices.length) return answer === 'yes' ? 'Yes' : 'No'
  const options = choices.filter(choice => comparable(choice) === answer)
  return options.length === 1 ? options[0] : ''
}
// "Which university do you attend? Select "Other" if not listed": Other, but
// only when no choice can be the person's school under a shorter name (MIT,
// UChicago, Caltech, Penn). A list cut off at 60 choices proves nothing.
function schoolNotListed(label, choices, facts, kind) {
  if (!/\b(?:university|college|school)\b/.test(label) || !/\bother\b.*\b(?:not listed|not on (?:the|this) list|unlisted)\b/.test(label)) return ''
  // Not read yet: worth reading the list for.
  if (!choices.length) return ['select', 'listbox'].includes(kind) ? 'Other' : ''
  const others = choices.filter(choice => /^other\b/i.test(choice)), parts = text => comparable(text).split(/[^a-z0-9]+/).filter(Boolean)
  const name = parts(facts?.school || '').filter(word => !/^(?:the|of|at|in|and|for)$/.test(word))
  if (others.length !== 1 || !name.length || choices.length >= 60) return ''
  const short = name.map(word => word[0]).join(''), own = name.filter(word => !/^(?:university|college|institute|school|state)$/.test(word))
  const close = choices.some(choice => choice !== others[0] && parts(choice).some(part => part.length > 1 && short.startsWith(part) ||
    own.some(word => part.includes(word) || word.slice(0, 3) === part.slice(0, 3))))
  return close ? '' : others[0]
}
export function preferenceAnswer(details, question, choices = [], facts = {}, kind = '') {
  const background = confirmedBackgroundAnswer(details, question, choices, kind)
  if (background) return background
  const label = comparable(question).replace(/[?:*.]+$/g, '').trim()
  const graduated = graduationDate(details, label, choices, facts) || graduationWithin(details, label, choices, facts, kind) || schoolNotListed(label, choices, facts, kind)
  if (graduated) return graduated
  const key = prompts.find(([, pattern]) => pattern.test(label))?.[0]
  if (!key || !details?.[key]) return ''
  let candidates = [details[key]]
  // The second place asked for is the second one saved.
  if (key === 'workLocations') candidates = details[key].split('\n').slice(/^second/.test(label) ? 1 : 0)
  if (key === 'preferredTeams') candidates = details[key]
  if (key === 'graduationMonth') {
    const month = MONTHS[Number(details[key]) - 1]
    if (!month) return ''
    candidates = [month, month.slice(0, 3), String(Number(details[key])), String(details[key]).padStart(2, '0')]
  }
  if (key === 'workMode') {
    const modes = { onsite: ['On-site', 'Onsite', 'In office'], hybrid: ['Hybrid'], remote: ['Remote'], any: ['No preference', 'Any'] }
    candidates = modes[details[key]] || []
  }
  if ((key === 'availableFrom' || key === 'availableUntil') && !choices.length) return dateFor(details[key], kind)
  if (!choices.length) return candidates[0] || ''
  if (key === 'workLocations' && /^(?:primary|first)\b/.test(label)) candidates = candidates.slice(0, 1)
  for (const value of candidates) {
    const option = choices.find(choice => typeof choice === 'string' && comparable(choice) === comparable(value))
    if (option) return option
  }
  return ''
}
