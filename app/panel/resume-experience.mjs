// Only reviewed rows are persisted. A proposal comes exclusively from the work
// section of the resume and can be edited or discarded before saving.
const monthNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const monthPattern = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const datePattern = '(?:' + monthPattern + '\\.?\\s+(?:19|20)\\d{2}|(?:0?[1-9]|1[0-2])/(?:19|20)\\d{2}|(?:19|20)\\d{2}(?:-(?:0[1-9]|1[0-2]))?)'
const range = new RegExp('\\b(' + datePattern + ')\\s*(?:[-–—]|to)\\s*(' + datePattern + '|Present|Current|Now)\\b', 'i')
const experience = /^(?:(?:professional|relevant|work|industry|internship|employment)\s+)*(?:experience|employment history|work history|internships)\s*:?$/i
const otherSection = /^(?:education|academic background|leadership(?: experience)?|projects|activities|skills|technical skills|certifications|interests|awards|publications|volunteer(?:ing| experience)?)(?:\s+(?:and|&)\s+(?:activities|interests|skills|awards|honors))?\s*:?$/i
const titleHint = /\b(?:analyst|associate|assistant|intern(?:ship)?|coordinator|engineer|designer|scientist|specialist|consultant|manager|director|officer|founder|co-?founder|lead|teacher|developer|researcher|architect|president|editor|supervisor|instructor|trader|strategist|advisor|adviser|fellow|representative|ambassador|tutor|writer|accountant|auditor|banker|underwriter|economist|programmer|administrator|clerk|chair(?:person)?|captain|mentor|recruiter|planner|technician|controller|partner|principal|vp|vice president|head of [a-z]+)\b/i
// A place ends with a state code, a US state or a country: never "Analyst, Example Capital".
const REGION = '(?:[A-Z]{2}|D\\.?C\\.?|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|USA|United States|Canada|Ontario|Quebec|British Columbia|Alberta|United Kingdom|England|Scotland|Ireland|France|Germany|Spain|Italy|Netherlands|Switzerland|Sweden|Poland|India|China|Japan|Korea|South Korea|Singapore|Hong Kong|Taiwan|Australia|Brazil|Mexico|Israel|UAE|United Arab Emirates)'
const locationEnd = new RegExp(',\\s*' + REGION + '$')
// Cities with more than one word, so "Example Capital New York, NY" splits at the city.
const LONG_CITIES = new RegExp('(?:^|\\s)((?:new york|san francisco|los angeles|san diego|san jose|las vegas|salt lake city|jersey city|kansas city|st\\.? louis|new orleans|fort worth|el paso|washington d\\.?c\\.?|hong kong|sao paulo|mexico city|tel aviv|kuala lumpur|buenos aires|rio de janeiro|new delhi|stony brook|palo alto|menlo park|mountain view|santa monica|santa clara|redwood city|foster city|ann arbor|college station|chapel hill|east lansing|west lafayette|state college|long island city|white plains|greenwich village|short hills|red bank|jersey shore),\\s*' + REGION + ')$', 'i')
// "Example Capital New York, NY" (a tab stop flattened to a space): employer and city.
function splitTrailingLocation(token) {
  if (!locationEnd.test(token)) return [token]
  const long = LONG_CITIES.exec(token)
  const city = long ? long[1] : (new RegExp("(?:^|\\s)([A-Z][\\w.'-]+,\\s*" + REGION + ')$').exec(token) || [])[1]
  if (!city) return [token]
  const rest = token.slice(0, token.length - city.length).replace(/[\s,|—–-]+$/, '').trim()
  return rest ? [rest, city.trim()] : [city.trim()]
}
const dateValid = /^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?$/
const bullet = /^[-*•●▪◦]\s*/

function dateFrom(text) {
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
const workLine = /^(?:analyzed|assisted|automated|built|collaborated|conducted|coordinated|created|delivered|designed|developed|drove|evaluated|helped|implemented|improved|increased|launched|led|maintained|managed|modeled|organized|performed|prepared|presented|produced|ran|reduced|researched|reviewed|sold|supported|taught|tracked|worked|wrote)\s/i
// Employer, title and location from the words around one date range, or null.
// A spaced hyphen is the separator people type most ("Example Capital - Summer
// Analyst"), but also part of titles ("Analyst - Equity Research").
function position(parts, hyphen = false) {
  let tokens = parts.filter(Boolean).flatMap(part => part.split(hyphen ? /\s*\|\s*|\s+[—–-]\s+|\s{2,}|\t+/ : /\s*\|\s*|\s+[—–]\s+|\s{2,}|\t+/)).map(t => t.trim()).filter(Boolean)
  tokens = tokens.flatMap(splitTrailingLocation)
  // "Summer Analyst, Example Capital" or "Example Capital, Summer Analyst".
  tokens = tokens.flatMap(token => {
    if (locationEnd.test(token) || !titleHint.test(token) || !token.includes(',')) return [token]
    const pieces = token.split(/\s*,\s*/)
    return pieces.length === 2 && pieces.filter(piece => titleHint.test(piece)).length === 1 ? pieces : [token]
  })
  const titles = tokens.filter(t => titleHint.test(t))
  if (tokens.length < 2 || tokens.length > 4 || titles.length !== 1) return null
  const title = titles[0], others = tokens.filter(t => t !== title)
  const location = others.find(t => locationEnd.test(t) || /^remote$/i.test(t)) || ''
  const employers = others.filter(t => t !== location)
  if (employers.length !== 1 || !employers[0] || [title, location, employers[0]].some(t => t.length > 200)) return null
  if (employers[0].split(/\s+/).length > 8 || /[.!?]$/.test(employers[0]) || workLine.test(employers[0])) return null
  return { employer: employers[0], title, location }
}

export function extractResumeExperience(text) {
  if (typeof text !== 'string') return []
  const lines = text.slice(0, 200000).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const start = lines.findIndex(line => experience.test(line))
  if (start < 0) return []
  const rows = []
  // Lines without a bullet since the last date range: the open position's
  // description, then perhaps the next position's heading.
  let header = [], active = null
  const describe = added => {
    if (active && added.length) active.description = [active.description, ...added].filter(Boolean).join('\n').slice(0, 6000)
  }
  for (const line of lines.slice(start + 1)) {
    if (otherSection.test(line) || rows.length >= 25) break
    if (bullet.test(line)) {
      describe(header)
      header = []
      describe([line.replace(bullet, '')])
      continue
    }
    const dates = line.match(range)
    if (!dates) {
      header.push(line)
      continue
    }
    const remaining = line.replace(dates[0], '').replace(/^[\s|—–,;-]+|[\s|—–,;-]+$/g, '')
    // The two lines above, then only the line just above, then this line
    // alone: description lines without a bullet can sit before a position.
    let found = null, used = 0
    for (const lines of [header.slice(-2), header.slice(-1), []]) {
      found = position([...lines, remaining], true) || position([...lines, remaining])
      if (found) { used = lines.length; break }
    }
    // Without a match, the two lines above may be a heading Orbit cannot read.
    describe(header.slice(0, Math.max(0, header.length - (found ? used : 2))))
    header = []
    active = null
    if (!found) continue
    const current = /^(?:present|current|now)$/i.test(dates[2])
    active = { ...found, startDate: dateFrom(dates[1]), endDate: current ? '' : dateFrom(dates[2]), current, description: '' }
    rows.push(active)
  }
  describe(header)
  return rows
}
