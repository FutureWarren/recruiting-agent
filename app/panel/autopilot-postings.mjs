import { postingIdentity } from './application-scope.mjs'
import { AUTOMATIC_SUBMIT_ALLOWED } from './store-policy.mjs'

const uniqueLines = value => [...new Set((Array.isArray(value) ? value : String(value || '').split('\n')).map(item => String(item).trim()).filter(Boolean))]

// The sites Autopilot can apply on, as people know them.
export const SUPPORTED_SITES = 'Workday, Greenhouse, Lever, Ashby, SmartRecruiters, iCIMS, Oracle, Taleo, SuccessFactors or Optiver event applications'

export function postingLink(input) {
  const scope = postingIdentity(input)
  if (!scope) throw new Error('Use a direct job link from ' + SUPPORTED_SITES + '.')
  const url = new URL(input)
  if (url.port) throw new Error('Use the public employer job link.')
  const [, ats, board, id] = scope.split('|')
  const path = url.pathname.replace(/\/+$/, '')
  // The form on its own page: firms that send Greenhouse's posting back to their own site still have it.
  if (ats === 'greenhouse' && /^\/embed\/job_app$/i.test(path)) return { scope, url: `${url.origin}/embed/job_app?for=${board}&token=${id}`, board, id }
  if (ats === 'workday' && !/\/job\/(?:[^/]+\/)?[^/]+(?:\/apply(?:\/applyManually)?)?$/i.test(path)) throw new Error('Use the Workday posting link.')
  if (ats === 'lever' && !/^\/[\w-]+\/[\da-f-]+(?:\/apply)?$/i.test(path)) throw new Error('Use the Lever posting link.')
  if (ats === 'greenhouse' && !/^\/[\w-]+\/jobs\/\d+$/i.test(path)) throw new Error('Use the public Greenhouse posting link.')
  url.hash = ''
  // Taleo and SuccessFactors name the job in the query; elsewhere it is noise (tracking).
  if (!['taleo', 'successfactors'].includes(ats)) url.search = ''
  url.pathname = ats === 'workday' ? path.replace(/\/apply(?:\/applyManually)?$/i, '') + '/apply/applyManually'
    : ats === 'lever' ? path.replace(/\/apply$/i, '') + '/apply'
      : ats === 'ashby' ? path.replace(/\/application$/i, '') + '/application' : ats === 'optiver' ? path.replace(/\/apply$/i, '') + '/apply'
        : ats === 'oracle' ? path.replace(/\/jobs\/preview\/(\d+)$/i, '/job/$1') : path
  return { scope, url: url.href, board, id }
}

// Autopilot applies to the jobs the person lists. It does not scan job boards:
// finding jobs is a separate job source. A plan saved by an earlier version
// may still hold boards and job titles; they are ignored.

// ---- Bulk import: every job link in pasted text or an uploaded list ----
const LINK = /https?:\/\/[^\s"'<>()\[\]{}|\\^`]+/gi
// A link copied from a spreadsheet or a chat may end with punctuation.
const trimLink = raw => raw.replace(/[.,;:!?)\]}>»”’'"]+$/, '')
// One entry per distinct posting, in the order found. `label` is nearby text
// on the same line or row (a title or company), shown only to the person.
export function extractLinks(rows, limit = 500) {
  const found = [], seen = new Set()
  for (const row of Array.isArray(rows) ? rows : String(rows || '').split(/\r?\n/)) {
    const cells = Array.isArray(row) ? row.map(cell => String(cell ?? '')) : [String(row ?? '')]
    const line = cells.join(' ')
    const links = [...line.matchAll(LINK)].map(match => trimLink(match[0]))
    // Without list bullets or numbering ("- ", "• ", "1. ", "2) ") and trailing punctuation.
    const tidyCell = cell => cell.replace(LINK, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:[-–—•*·>]+\s*|\d{1,3}[.)]\s+)+/, '').replace(/[\s:,;(\[–—-]+$/, '').trim()
    const label = cells.map(tidyCell).filter(cell => cell && !/^(?:apply|link|url|apply here|click here)$/i.test(cell)).join(' · ').slice(0, 160)
    for (const raw of links) {
      if (found.length >= limit) return found
      const key = raw.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      found.push({ raw, label })
    }
  }
  return found
}
// What each found link would become in Autopilot: ready, a duplicate of
// another posting in the same list or already queued, already applied to in
// Tracker, or not a supported job link (with the site named).
export function previewLinks(found, { queued = [], applied = [] } = {}) {
  const queuedKeys = new Set(queued.map(canonicalPostingKey)), appliedKeys = new Set(applied.map(canonicalPostingKey)), listed = new Set()
  return found.map(({ raw, label }) => {
    let host = ''
    try { host = new URL(raw).hostname } catch { /* Shown as unsupported below. */ }
    try {
      const link = postingLink(raw), key = canonicalPostingKey(link.scope)
      if (listed.has(key)) return { raw, label, host, status: 'duplicate', reason: 'Listed twice.' }
      listed.add(key)
      if (appliedKeys.has(key)) return { raw, label, host, status: 'applied', reason: 'Already submitted in Tracker.' }
      if (queuedKeys.has(key)) return { raw, label, host, status: 'queued', reason: 'Already in Autopilot.' }
      return { raw, label, host, status: 'ready', url: link.url, scope: link.scope, provider: link.scope.split('|')[1] }
    } catch (error) {
      return { raw, label, host, status: 'unsupported', reason: host ? 'Not a job link Autopilot supports yet (' + host + ').' : 'Not a web address.' }
    }
  })
}

export function compilePlan(input = {}) {
  const links = uniqueLines(input.links).map(postingLink)
  if (!links.length) throw new Error('Add the job links to apply to.')
  // The store edition always stops at Review: the person submits each application.
  return { links, submit: AUTOMATIC_SUBMIT_ALLOWED && input.submit === true }
}

// Different public Greenhouse host aliases can point to the same requisition.
// Retain the actual origin in scope for permissions; normalize only for deduplication.
export function canonicalPostingKey(scope) {
  if (typeof scope !== 'string') return ''
  const [origin, provider, board, id] = scope.split('|')
  if (provider !== 'greenhouse') return scope
  const region = /^https:\/\/(?:boards|job-boards)(\.eu)?\.greenhouse\.io$/.exec(origin)
  return region ? ['greenhouse', region[1] ? 'eu' : 'global', board, id].join('|') : scope
}
