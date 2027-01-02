// Only reviewed rows are persisted. A proposal comes exclusively from the work
// section of the resume and can be edited or discarded before saving.
const monthNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const monthPattern = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
export const datePattern = '(?:' + monthPattern + '\\.?\\s+(?:19|20)\\d{2}|(?:0?[1-9]|1[0-2])/(?:19|20)\\d{2}|(?:19|20)\\d{2}(?:-(?:0[1-9]|1[0-2]))?)'
const range = new RegExp('\\b(' + datePattern + ')\\s*(?:[-–—]|to)\\s*(' + datePattern + '|Present|Current|Now)\\b', 'i')
// "WORK & LEADERSHIP EXPERIENCE": one word of work makes it the work section.
const WORK = '(?:professional|relevant|work|industry|internship|employment)'
const ALSO = '(?:leadership|extra[- ]?curricular|co[- ]?curricular|volunteer(?:ing)?|community|campus|activities|teaching|research|project|military)'
const AND = '(?:\\s*(?:,|&|/|\\band\\b)\\s*|\\s+)'
export const experience = new RegExp('^(?:(?:' + ALSO + AND + ')*' + WORK + AND + '(?:(?:' + WORK + '|' + ALSO + ')' + AND + ')*)?(?:experiences?|employment history|work history|internships)\\s*:?$', 'i')
// The same without one: "LEADERSHIP & EXTRACURRICULAR EXPERIENCE" ends it.
const OUTSIDE = '(?:leadership|extra[- ]?curricular|co[- ]?curricular|volunteer(?:ing)?|community|campus|activities)'
// Headings that end the work section: "EXTRA-CURRICULAR ACTIVITIES", "Skills & Interests".
const ABOUT = '(?:extra[- ]?curriculars?|co[- ]?curriculars?|academic|technical|personal|additional|other|selected|relevant|campus|community|student|leadership|professional|key|computer)'
const TOPIC = '(?:education|(?:academic|educational) background|leadership(?: experience| roles)?|projects?|activit(?:y|ies)|extra[- ]?curriculars|skills?|interests?|hobbies|awards?|honou?rs?|achievements?|accomplishments?|publications?|certifications?|certificates?|licen[sc]es?|volunteer(?:ing| work| experience)?|community service|involvement|languages?|coursework|affiliations?|memberships?|information|references)'
export const otherSection = new RegExp('^(?:' + OUTSIDE + '(?:' + AND + OUTSIDE + ')*\\s+experiences?|(?:' + ABOUT + '\\s+)*' + TOPIC + '(?:(?:\\s*(?:,|&|/|\\band\\b)\\s*)+(?:' + ABOUT + '\\s+)*' + TOPIC + ')*)\\s*:?$', 'i')
const titleHint = /\b(?:analyst|associate|assistant|intern(?:ship)?|coordinator|engineer|designer|scientist|specialist|consultant|manager|director|officer|founder|co-?founder|lead|teacher|developer|researcher|architect|president|editor|supervisor|instructor|trader|strategist|advisor|adviser|fellow|representative|ambassador|tutor|writer|accountant|auditor|banker|underwriter|economist|programmer|administrator|clerk|chair(?:person)?|captain|mentor|recruiter|planner|technician|controller|partner|principal|vp|vice president|head of [a-z]+|barista|bartender|cashier|waiter|waitress|receptionist|secretary|treasurer|trainee|apprentice|lifeguard|nurse|photographer|videographer|producer|translator|interpreter|paralegal|attorney|lawyer|professor|lecturer|reporter|journalist|copywriter|marketer|contractor|counsell?or|extern|co-?op|ceo|cfo|coo|cto|[a-z]+ (?:coach|chef|worker|staff|driver|operator|member))\b/i
// A place ends with a state code, a US state or a country: never "Analyst, Example Capital".
const REGION = '(?:[A-Z]{2}|D\\.?C\\.?|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|USA|United States|Canada|Ontario|Quebec|British Columbia|Alberta|United Kingdom|England|Scotland|Ireland|France|Germany|Spain|Italy|Netherlands|Switzerland|Sweden|Poland|India|China|Japan|Korea|South Korea|Singapore|Hong Kong|Taiwan|Australia|Brazil|Mexico|Israel|UAE|United Arab Emirates)'
const locationEnd = new RegExp(',\\s*' + REGION + '$')
// "Beijing, CN (Hybrid)": the way of working stays with the place.
const MODE = /\s*\((?:hybrid|remote|virtual|on-?site|in-?person)\)$/i
const isPlace = token => locationEnd.test(token.replace(MODE, '')) || /^(?:remote|hybrid)$/i.test(token)
// Cities with more than one word, so "Example Capital New York, NY" splits at the city.
const LONG_CITY = /(?:^|\s)((?:new york(?: city)?|san francisco|los angeles|san diego|san jose|las vegas|salt lake city|jersey city|kansas city|st\.? louis|new orleans|fort worth|el paso|washington d\.?c\.?|hong kong|sao paulo|mexico city|tel aviv|kuala lumpur|buenos aires|rio de janeiro|new delhi|stony brook|palo alto|menlo park|mountain view|santa monica|santa clara|redwood city|foster city|ann arbor|college station|chapel hill|east lansing|west lafayette|state college|long island city|white plains|greenwich village|short hills|red bank|jersey shore))$/i
const CITY_BEGINS = /^(?:san|santa|st\.?|saint|fort|los|las|el|la|new|north|south|east|west|mount|lake|palm|port|grand|cedar|long|ho|sao|cape|abu)\s+\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*)?$/iu
// The city these words end with. `own`: a comma set them apart from the employer.
function cityAt(words, own) {
  const slash = words.indexOf('/')
  if (slash > 0) {
    // "Shanghai/Hong Kong": each one after the first is a city and nothing else.
    const rest = words.slice(slash + 1).split('/').map(part => part.trim()), first = cityAt(words.slice(0, slash).trim(), own)
    if (first && rest.every(part => part && cityAt(part, true) === part)) return words.slice(words.indexOf(first, slash - first.length - 1))
  }
  const long = LONG_CITY.exec(words)?.[1]
  if (long) return long
  if (CITY_BEGINS.test(words)) return words
  return /(?:^|\s)(\p{Lu}[\p{L}\d_.'’-]*)$/u.exec(words)?.[1] || ''
}
// "Example Capital New York, NY" (a tab stop flattened to a space): employer and city.
export function splitTrailingLocation(token) {
  const mode = MODE.exec(token)?.[0] || '', bare = token.slice(0, token.length - mode.length)
  const end = locationEnd.exec(bare)
  if (!end) return [token]
  const before = bare.slice(0, end.index), comma = before.lastIndexOf(',')
  // "Hong Kong" is city and region in one: only commas tell its parts apart.
  const ownRegion = /^,\s*(?:Hong Kong|Singapore)$/.test(end[0])
  if (ownRegion && comma < 0) return [token]
  const city = ownRegion ? before.slice(comma + 1).trim() : cityAt(before.slice(comma + 1).trim(), comma >= 0)
  if (!city) return [token]
  let rest = before.slice(0, before.length - city.length).replace(/[\s,|—–-]+$/, '').trim(), place = (city + end[0] + mode).trim()
  // "Example Capital Hybrid; Shanghai, CN": the way of working stands before the city.
  const ahead = !mode && /(?:^|\s+)(?:(hybrid|remote|virtual|on-?site|in-?person)\s*[;/]|\((hybrid|remote|virtual|on-?site|in-?person)\)\s*;?)$/i.exec(rest)
  if (ahead) { rest = rest.slice(0, ahead.index).replace(/[\s,|—–-]+$/, ''); place += ' (' + (ahead[1] || ahead[2]) + ')' }
  return rest ? [rest, place] : [place]
}
const dateValid = /^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?$/
// Signs that open a list item, also Word's own and the letter "o" it uses for a circle.
export const bullet = /^(?:[-*•●▪◦⚫⚪○■□◆◇‣⁃∙·➢\uf000-\uf0ff]\s*|o\s+(?=\S))/

export function dateFrom(text) {
  if (dateValid.test(text)) return text
  const parts = text.replace('.', '').split(/[\s/]+/)
  const month = /^\d+$/.test(parts[0]) ? Number(parts[0]) : monthNames.indexOf(parts[0].slice(0, 3).toLowerCase()) + 1
  return month && parts[1] ? parts[1] + '-' + String(month).padStart(2, '0') : ''
}

export function normalizeWorkExperience(input = []) {
  if (!Array.isArray(input) || input.length > 25) throw new TypeError('Use a list of up to 25 positions.')
  const rows = []
  for (const source of input) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new TypeError('Each position needs its own row.')
    const row = {}
    for (const key of ['employer', 'title', 'location', 'startDate', 'endDate', 'description']) {
      if (source[key] != null && typeof source[key] !== 'string') throw new TypeError('Enter position details as text.')
      row[key] = (source[key] || '').trim()
      if (row[key].length > (key === 'description' ? 6000 : 200)) throw new RangeError('A position detail is too long.')
    }
    row.current = typeof source.current === 'boolean' ? source.current : null
    if (Object.values(row).every(v => !v) && row.current !== true) continue
    for (const date of [row.startDate, row.endDate]) if (date && !dateValid.test(date)) throw new TypeError('Use YYYY or YYYY-MM for position dates.')
    if (row.startDate && row.endDate && row.endDate.slice(0, row.startDate.length) < row.startDate.slice(0, row.endDate.length)) throw new TypeError('The end date must follow the start date.')
    if (row.current && row.endDate) throw new TypeError('A current position cannot have an end date.')
    rows.push(row)
  }
  return rows
}

// A line of work done, not an employer's name.
const workLine = /^(?:analyzed|assisted|automated|built|collaborated|conducted|coordinated|created|delivered|designed|developed|drove|evaluated|helped|implemented|improved|increased|launched|led|maintained|managed|modeled|organized|performed|prepared|presented|produced|ran|reduced|researched|reviewed|sold|supported|taught|tracked|worked|wrote|promoted|received|awarded|completed|won|selected|chosen|attended|participated|graduated|joined)\s/i
// "ExamplePod, Inc." ends with a dot and is no sentence.
const SUFFIX = '(?:Inc|Ltd|Co|Corp|Bros|LLC|LLP|L\\.?L\\.?[CP]|L\\.?P|S\\.?A|N\\.?A|PLC|Intl)'
const companyEnd = new RegExp('\\b' + SUFFIX + '\\.$', 'i'), beforeCompanyEnd = new RegExp('\\s*,(?!\\s*' + SUFFIX + '\\b)\\s*', 'i')
const sentence = text => /[.!?]$/.test(text) && !companyEnd.test(text)
// Employer, title and location from the words around one date range, or null.
// A spaced hyphen is the separator people type most ("Example Capital - Summer
// Analyst"), but also part of titles ("Analyst - Equity Research").
// `split`: 'dash', 'hyphen' or 'pipe', where a dash is part of the employer.
// `known`: the one title, where the layout alone tells it.
const SPLIT = { dash: /\s*\|\s*|\s+[—–]\s+|\s{2,}|\t+/, hyphen: /\s*\|\s*|\s+[—–-]\s+|\s{2,}|\t+/, pipe: /\s*\|\s*|\s{2,}|\t+/ }
function position(parts, split, known = '') {
  let tokens = parts.filter(Boolean).flatMap(part => part === known ? [part] : part.split(SPLIT[split])).map(t => t.trim()).filter(Boolean)
  const isTitle = token => known ? token === known : titleHint.test(token)
  tokens = tokens.flatMap(token => token === known ? [token] : splitTrailingLocation(token))
  // "Summer Analyst, Example Capital" or "Example Capital, Summer Analyst".
  tokens = tokens.flatMap(token => {
    if (known || isPlace(token) || !titleHint.test(token)) return [token]
    const self = /^(.+?)[\s,]+(self[- ]employed|freelance)$/i.exec(token)
    if (self) return [self[1], self[2]]
    const pieces = token.split(beforeCompanyEnd)
    return pieces.length === 2 && pieces.filter(piece => titleHint.test(piece)).length === 1 ? pieces : [token]
  })
  const titles = tokens.filter(isTitle)
  if (tokens.length < 2 || tokens.length > 4 || titles.length !== 1) return null
  const title = titles[0], others = tokens.filter(t => t !== title)
  if (split === 'pipe' && /\s[—–-]\s/.test(title) || title.split(/\s+/).length > 14 || sentence(title) || workLine.test(title)) return null
  let location = others.find(isPlace) || '', employers = others.filter(t => t !== location)
  // "Example Capital, Hong Kong": a city that is its own region.
  const own = !employers.length && /^([^,]+),\s*(Hong Kong|Singapore)$/.exec(location)
  if (own) { employers = [own[1].trim()]; location = own[2] }
  if (employers.length !== 1 || !employers[0] || [title, location, employers[0]].some(t => t.length > 200)) return null
  if (employers[0].split(/\s+/).length > 8 || sentence(employers[0]) || workLine.test(employers[0])) return null
  return { employer: employers[0], title, location }
}
const read = (parts, known) => position(parts, 'hyphen', known) || position(parts, 'dash', known) || position(parts, 'pipe', known)

// "Jun 2026 (Anticipated)": a job still to come has one date, and only where
// the line says so. It gets no end and is not a current one.
const COMING = '(?:anticipated|expected|incoming|upcoming)'
const startsLater = new RegExp('(?:\\b(?:' + COMING + '|starting|starts)\\s*:?\\s*)?\\b(' + datePattern + ')\\s*(?:\\(?\\s*' + COMING + '(?:\\s+start(?: date)?)?\\s*\\)?)?$', 'i')
// "Marketing Intern  Aug 2022": one month, and nothing about its end.
const oneMonth = new RegExp('\\(?\\b(' + monthPattern + '\\.?\\s+(?:19|20)\\d{2}|(?:0?[1-9]|1[0-2])/(?:19|20)\\d{2})\\)?$', 'i')
const saysLater = new RegExp('\\b(?:' + COMING + '|starting|starts)\\b', 'i')
const said = new RegExp('\\(\\s*' + COMING + '(?:\\s+start(?: date)?)?\\s*\\)', 'gi')
// "Jun-Aug 2025": the year belongs to both months.
const sharedYear = new RegExp('\\b(' + monthPattern + ')\\.?\\s*([-–—]|to)\\s*(' + monthPattern + '\\.?\\s+((?:19|20)\\d{2}))\\b', 'i')
const trimmed = text => text.replace(/\s{3,}/g, '  ').replace(/^[\s|—–,;-]+|[\s|—–,;-]+$/g, '')

// The dates of a line, and the words around them. Two stays with one employer
// ("Jul 2023-Sept 2023, May 2024-Present") are two sets of dates.
function datedLine(line) {
  const spans = []
  let rest = line
  for (let dates = rest.match(range); dates && spans.length < 4; dates = rest.match(range)) {
    const current = /^(?:present|current|now)$/i.test(dates[2])
    spans.push({ startDate: dateFrom(dates[1]), endDate: current ? '' : dateFrom(dates[2]), current })
    rest = rest.replace(dates[0], '')
  }
  if (spans.length) return { spans, words: trimmed(rest.replace(said, '')), ranged: true }
  const later = saysLater.test(line) ? line.match(startsLater) : null, single = later || line.match(oneMonth)
  if (!single) return null
  const words = trimmed(line.replace(single[0], '').replace(said, ''))
  if (!words || workLine.test(words) || /\b(?:in|on|since|by|until|from|through|during|of|for|to)$/i.test(words)) return null
  return { spans: [{ startDate: dateFrom(single[1]), endDate: '', current: later ? false : null }], words, ranged: false }
}
const short = line => line && !bullet.test(line) && !otherSection.test(line) && !experience.test(line) && line.split(/\s+/).length <= 14 && !sentence(line) && !workLine.test(line) && !datedLine(line)

export function extractResumeExperience(text) {
  if (typeof text !== 'string') return []
  const all = text.slice(0, 200000).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const start = all.findIndex(line => experience.test(line))
  if (start < 0) return []
  const after = all.slice(start + 1), stop = after.findIndex(line => otherSection.test(line))
  const lines = (stop < 0 ? after : after.slice(0, stop)).map(line => range.test(line) ? line : line.replace(sharedYear, '$1 $4 $2 $3'))
  const first = readPositions(lines)
  // "Example Cafe, New York" over "Tea Artisan, May 2024 - Present": a title Orbit
  // has no word for, where another job of this resume has the same two lines.
  return first.above ? readPositions(lines, true).rows : first.rows
}

function readPositions(lines, trusted = false) {
  const rows = []
  // Lines without a bullet since the last date range: the open position's
  // description, then perhaps the next position's heading.
  let header = [], active = [], under = null, titleAbove = false, titleBelow = false, above = false
  const describe = added => {
    if (added.length) for (const row of active) row.description = [row.description, ...added].filter(Boolean).join('\n').slice(0, 6000)
  }
  for (let index = 0; index < lines.length && rows.length < 25; index++) {
    const line = lines[index]
    if (bullet.test(line)) {
      describe(header)
      header = []
      describe([line.replace(bullet, '')])
      continue
    }
    const dated = datedLine(line)
    if (!dated) {
      header.push(line)
      continue
    }
    const { words } = dated, titled = titleHint.test(words), next = lines[index + 1]
    let found = null, used = 0, below = false, over = false
    // A line that says it all needs no other.
    const alone = read([words])
    if (alone?.location) found = alone
    const nextTitle = !titled && short(next) && titleHint.test(next) ? read([words, next]) : null
    const lastTitle = !titled && header.length && titleHint.test(header.at(-1)) ? read([header.at(-1), words]) : null
    if (!found && !titled && (nextTitle || lastTitle)) {
      // The employer stands between two titles: the layout of the others
      // decides whose it is, and without one it is nobody's.
      below = Boolean(nextTitle) && (!lastTitle || titleBelow)
      if (below) found = nextTitle
      else if (!nextTitle || titleAbove) { found = lastTitle; used = 1; titleAbove = true }
      if (below) titleBelow = true
    } else if (!found) {
      // The two lines above, then only the line just above, then this line
      // alone: description lines without a bullet can sit before a position.
      for (const count of [2, 1]) {
        if (found || header.length < count) continue
        found = read([...header.slice(-count), words])
        if (found) { used = count; over = titled && count === 1 }
      }
      found ||= alone
      if (!found && titled && !header.length && short(next)) {
        // The employer below its title and dates, where it names its place.
        const place = read([words, next])
        if (place?.location) { found = place; below = true }
      }
      // A second title under the employer read just before.
      if (!found && titled && !header.length && under && !/\||\t| {2}/.test(words) && !short(next)) found = { ...under, title: words }
      if (!found && trusted && !titled && words && header.length && short(words) && !/\||\t| {2}|,/.test(words)) {
        const unknown = read([header.at(-1), words], words)
        if (unknown?.location && !titleHint.test(header.at(-1))) { found = unknown; used = 1; over = true }
      }
    }
    // One month in a line that is no position is part of the text.
    if (!found && !dated.ranged) {
      header.push(line)
      continue
    }
    // Without a match, the two lines above may be a heading Orbit cannot read.
    describe(header.slice(0, Math.max(0, header.length - (found ? used : 2))))
    header = []
    active = []
    if (over || !found) under = found && { employer: found.employer, location: found.location }
    else if (used || !titled || alone) under = null
    if (!found) continue
    if (over && found.location) above = true
    active = dated.spans.map(span => ({ ...found, ...span, description: '' }))
    rows.push(...active)
    if (below) index++
  }
  describe(header)
  return { rows: rows.slice(0, 25), above }
}
