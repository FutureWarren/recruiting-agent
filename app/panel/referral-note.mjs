// Referral help for a saved job: a LinkedIn people search the person opens
// themselves, and a short note they can edit and copy. Nothing is sent by
// Orbit, and Orbit never reads LinkedIn pages.

// LinkedIn limits a connection request note to 300 characters.
export const REFERRAL_NOTE_LIMIT = 300

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

// A people search on LinkedIn for this company, optionally narrowed to the
// person's own school (alumni are the most likely to help).
export function peopleSearchUrl(company, school = '') {
  const keywords = [clean(company, 120), clean(school, 120)].filter(Boolean).join(' ')
  if (!clean(company, 120)) return null
  const url = new URL('https://www.linkedin.com/search/results/people/')
  url.searchParams.set('keywords', keywords)
  return url.href
}

// A short, editable message asking someone at the company about the role.
export function referralNote({ firstName = '', school = '' } = {}, { title = '', company = '' } = {}) {
  const me = clean(firstName, 60)
  const from = clean(school, 100)
  const role = clean(title, 90)
  const employer = clean(company, 80) || 'your company'
  const intro = me ? `I'm ${me}${from ? ` from ${from}` : ''}.` : from ? `I'm from ${from}.` : ''
  const applied = role ? `I just applied for the ${role} role at ${employer}` : `I just applied to ${employer}`
  const ask = 'and would value 10 minutes of your perspective on the team. If I seem like a fit, would you consider referring me? Thank you!'
  const full = ['Hi,', intro, applied, ask].filter(Boolean).join(' ')
  if (full.length <= REFERRAL_NOTE_LIMIT) return full
  // Too long with the full title: keep the request, drop the title.
  const shorter = ['Hi,', intro, `I just applied to ${employer}`, ask].filter(Boolean).join(' ')
  return shorter.length <= REFERRAL_NOTE_LIMIT ? shorter : shorter.slice(0, REFERRAL_NOTE_LIMIT - 1) + '…'
}
