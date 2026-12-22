// Same reader as Orbit for Chrome (extension/resume-experience.mjs), so the setup
// dialog proposes the positions Chrome would. The person reviews every row.
const monthNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const monthPattern = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const datePattern = '(?:' + monthPattern + '\\.?\\s+(?:19|20)\\d{2}|(?:0?[1-9]|1[0-2])/(?:19|20)\\d{2}|(?:19|20)\\d{2}(?:-(?:0[1-9]|1[0-2]))?)'
const range = new RegExp('\\b(' + datePattern + ')\\s*(?:[-–—]|to)\\s*(' + datePattern + '|Present|Current|Now)\\b', 'i')
const experience = /^(?:(?:professional|relevant|work|industry|internship|employment)\s+)*(?:experience|employment history|work history|internships)\s*:?$/i
const otherSection = /^(?:education|academic background|leadership(?: experience)?|projects|activities|skills|technical skills|certifications|interests|awards|publications|volunteer(?:ing| experience)?)(?:\s+(?:and|&)\s+(?:activities|interests|skills|awards|honors))?\s*:?$/i
const titleHint = /\b(?:analyst|associate|assistant|intern(?:ship)?|coordinator|engineer|designer|scientist|specialist|consultant|manager|director|officer|founder|lead|teacher|developer|researcher|architect|president|editor|supervisor|instructor)\b/i
const dateValid = /^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?$/
const bullet = /^[-*•●▪◦]\s*/

function dateFrom(text) {
  if (dateValid.test(text)) return text
  const parts = text.replace('.', '').split(/[\s/]+/)
  const month = /^\d+$/.test(parts[0]) ? Number(parts[0]) : monthNames.indexOf(parts[0].slice(0, 3).toLowerCase()) + 1
  return month && parts[1] ? parts[1] + '-' + String(month).padStart(2, '0') : ''
}

export function extractResumeExperience(text) {
  if (typeof text !== 'string') return []
  const lines = text.slice(0, 200000).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const start = lines.findIndex(line => experience.test(line))
  if (start < 0) return []
  const rows = []
  let header = [], active = null
  for (const line of lines.slice(start + 1)) {
    if (otherSection.test(line) || rows.length >= 25) break
    if (bullet.test(line)) {
      if (active) active.description = [active.description, line.replace(bullet, '')].filter(Boolean).join('\n').slice(0, 6000)
      continue
    }
    const dates = line.match(range)
    if (!dates) {
      header = [...header.slice(-2), line]
      active = null
      continue
    }
    const remaining = line.replace(dates[0], '').replace(/^[\s|—–,;]+|[\s|—–,;]+$/g, '')
    const tokens = [...header, remaining].filter(Boolean).flatMap(part => part.split(/\s*\|\s*|\s+[—–]\s+|\s{2,}|\t+/)).map(t => t.trim()).filter(Boolean)
    header = []
    active = null
    const titles = tokens.filter(t => titleHint.test(t))
    if (tokens.length < 2 || tokens.length > 4 || titles.length !== 1) continue
    const title = titles[0], others = tokens.filter(t => t !== title)
    const location = others.find(t => /,\s*(?:[A-Z]{2}|[A-Z][a-z]+(?: [A-Z][a-z]+)?)$/.test(t) || /^remote$/i.test(t)) || ''
    const employers = others.filter(t => t !== location)
    if (employers.length !== 1 || !employers[0] || [title, location, employers[0]].some(t => t.length > 200)) continue
    const current = /^(?:present|current|now)$/i.test(dates[2])
    active = { employer: employers[0], title, location, startDate: dateFrom(dates[1]), endDate: current ? '' : dateFrom(dates[2]), current, description: '' }
    rows.push(active)
  }
  return rows
}

const graduation=/\b(?:expected graduation|graduation(?: date| year)?|anticipated graduation|expected)\s*:?\s*([A-Za-z]+)\.?\s+20\d{2}\b/i;
/** The month on an explicit graduation line, as '1' to '12', or ''. */
export function resumeGraduationMonth(text){
  const index=monthNames.indexOf(String(text || '').slice(0,200000).match(graduation)?.[1]?.slice(0,3).toLowerCase());
  return index<0?'':String(index+1);
}
