// Chrome-local application metadata only. Never store form answers or infer submission.
import { AUTOFILL_FIELDS, SELF_IDENTIFICATION_FIELDS } from './autofill-profile-state.mjs'
import { requiredResumeOpen } from './resume-store.mjs'

export const APPLICATION_HISTORY_KEY = 'orbitApplicationHistoryV1'
export const APPLICATION_STATUSES = Object.freeze(['saved', 'in_progress', 'ready_for_review', 'user_confirmed_submitted'])
export const APPLICATION_STATUS_LABELS = Object.freeze({
  saved: 'Saved', in_progress: 'In progress', ready_for_review: 'Ready for your review',
  user_confirmed_submitted: 'Submitted · confirmed by you'
})
// The tracker names which profile facts filled a job; never self-identification.
const FIELDS = new Set([...AUTOFILL_FIELDS.filter(field => field !== 'applicationNotes' && !SELF_IDENTIFICATION_FIELDS.includes(field)), 'fullName', 'resume', 'languages'])
const JOB_QUERY_KEYS = new Set(['id', 'gh_jid', 'jobid', 'job_id', 'job', 'jid', 'requisitionid', 'requisition_id', 'reqid', 'positionid', 'postingid', 'career_job_req_id', 'company'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const text = (value, limit) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : ''
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0

export function canonicalApplicationUrl(value) {
  let url
  try { url = new URL(value) } catch { throw new Error('Open a normal job page before saving it.') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Only job pages without embedded credentials can be saved.')
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) if (!JOB_QUERY_KEYS.has(key.toLowerCase())) url.searchParams.delete(key)
  url.searchParams.sort()
  if (url.href.length > 2048) throw new Error('This job link is too long to save.')
  return url.href
}

// Known ATS hosts expose the employer as a path segment or subdomain. These are
// display hints only: the person can correct the company before any outreach.
const ATS_COMPANY = [
  [/^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/, url => url.pathname.split('/')[1]],
  [/^jobs(?:\.eu)?\.lever\.co$/, url => url.pathname.split('/')[1]],
  [/^jobs\.ashbyhq\.com$/, url => url.pathname.split('/')[1]],
  [/^apply\.workable\.com$/, url => url.pathname.split('/')[1]],
  [/^jobs\.smartrecruiters\.com$/, url => url.pathname.split('/')[1]],
  [/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/, (_url, match) => match[1]],
  [/^([a-z0-9-]+)\.bamboohr\.com$/, (_url, match) => match[1]]
]
const SLUG_STOPWORDS = new Set(['embed', 'job_app', 'jobs', 'careers', 'www', 'en-us', 'en'])
const humanize = slug => slug.split(/[-_]+/).filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(' ')
const squash = value => value.toLowerCase().replace(/[^a-z0-9]/g, '')

function atsCompany(value) {
  let url
  try { url = new URL(value) } catch { return '' }
  const host = url.hostname.toLowerCase()
  for (const [pattern, pick] of ATS_COMPANY) {
    const match = pattern.exec(host)
    if (!match) continue
    let slug = ''
    try { slug = decodeURIComponent(pick(url, match) || '') } catch { slug = '' }
    if (/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(slug) && !SLUG_STOPWORDS.has(slug.toLowerCase())) return humanize(slug)
  }
  return ''
}

// What Workday calls its own apply steps: never the name of a job.
const STEP_TITLE = /^(?:create account(?:\/sign in)?|sign ?in|log ?in|start your application|autofill with resume|my information|my experience|application questions.*|voluntary disclosures?|self[- ]identif(?:y|ication)|review|apply|careers?|workday|search for jobs)$/i
// The job's name for a list. On Workday a step's title ("Create Account") says
// nothing about the job, but its address does: /job/New-York/Equities-Analyst_R123.
export function jobTitle(url, pageTitle) {
  const raw = text(pageTitle, 300)
  let parsed
  try { parsed = new URL(url) } catch { return raw }
  // Oracle: "<step> - <job> - <site> Careers" on an apply step.
  if (/(^|\.)oraclecloud\.com$/i.test(parsed.hostname) && /\/apply(?:\/|$)/.test(parsed.pathname)) {
    const parts = raw.split(/\s+-\s+/)
    if (parts.length > 1 && /\bcareers$/i.test(parts.at(-1))) parts.pop()
    if (parts.length > 1 && /\/apply\/section\/\d+/.test(parsed.pathname)) parts.shift()
    return parts.join(' - ')
  }
  if (!/\.(?:myworkdayjobs|myworkdaysite)\.com$/i.test(parsed.hostname) || raw && !STEP_TITLE.test(raw)) return raw
  const slug = /\/job\/(?:[^/]+\/)?([^/]+)_[^/_]+(?:\/|$)/.exec(parsed.pathname)?.[1]
  if (!slug) return ''
  try { return text(decodeURIComponent(slug).replace(/-+/g, ' ').replace(/\s+/g, ' '), 300) } catch { return '' }
}

/** Best-effort role and employer from a job page title and URL. Never fetches the page. */
export function inferJobDetails(url, pageTitle) {
  const raw = jobTitle(url, pageTitle)
  const fromHost = atsCompany(url)
  const greenhouse = /^job application for (.+?) at (.+)$/i.exec(raw)
  if (greenhouse) return { title: text(greenhouse[1], 300), company: text(greenhouse[2], 200) }
  const segments = raw.split(/\s+[|–—]\s+|\s+-\s+/).map(part => part.trim()).filter(Boolean)
  const first = segments[0] || ''
  const at = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec(first)
  if (at && !/^(jobs?|careers?|work|life)$/i.test(at[1].trim())) return { title: text(at[1], 300), company: text(at[2], 200) }
  if (fromHost && segments.length > 1) {
    const index = segments.findIndex(part => squash(part).startsWith(squash(fromHost)))
    if (index >= 0) {
      const role = segments.filter((_, i) => i !== index).find(part => !/^(careers?|jobs?|greenhouse|lever|workday|ashby)$/i.test(part))
      return { title: text(role || raw, 300), company: text(segments[index], 200) }
    }
  }
  return { title: raw, company: fromHost }
}

export function applicationPayload(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid application record.')
  if (!APPLICATION_STATUSES.includes(input.status)) throw new Error('Choose a supported application status.')
  if (input.status === 'user_confirmed_submitted' && input.submissionSource !== 'user_confirmation') throw new Error('Confirm submission yourself after submitting on the employer’s page.')
  return {
    url: canonicalApplicationUrl(input.url), title: text(input.title, 300) || 'Saved application',
    company: text(input.company, 200), status: input.status,
    source: ['extension', 'web', 'mac'].includes(input.source) ? input.source : 'extension',
    filledFields: [...new Set(Array.isArray(input.filledFields) ? input.filledFields.filter(field => FIELDS.has(field)) : [])].slice(0, FIELDS.size),
    filledCount: Math.min(1000, count(input.filledCount)),
    remainingCount: input.remainingCount == null ? null : Math.min(1000, count(input.remainingCount)),
    submissionSource: input.status === 'user_confirmed_submitted' ? 'user_confirmation' : null
  }
}

export function normalizeApplication(input) {
  if (!UUID.test(input?.id || '')) throw new Error('Invalid application identifier.')
  return { id: input.id, ...applicationPayload(input), revision: count(input.revision),
    createdAt: text(input.createdAt, 40), updatedAt: text(input.updatedAt, 40) }
}

// Which part of an application a fill was for: the account it needs first, its
// resume upload, a step on the way, or the page that sends it.
function fillStep(summary) {
  if (summary?.registration) return 'account'
  if (summary?.review || summary?.lastStep || ['review', 'ready'].includes(summary?.agent?.next)) return 'last'
  return summary?.resumeUpload && !(summary.fields || []).some(field => field !== 'resume') ? 'resume' : 'page'
}
function fillProgress(summary) {
  const remainingCount = (summary.remainingCount || 0) + Number(requiredResumeOpen(summary))
  const open = remainingCount > 0 || summary.agent?.next === 'needsUser' || summary.agent?.needs?.length > 0 || summary.questionsToAnswer?.length > 0
  return { remainingCount, status: open ? 'in_progress' : 'ready_for_review' }
}

export function createApplicationStore(storage, { now = () => new Date().toISOString(), makeId = () => crypto.randomUUID() } = {}) {
  let queue = Promise.resolve()
  const serial = fn => { const next = queue.then(fn); queue = next.catch(() => {}); return next }
  async function read() {
    const raw = (await storage.get(APPLICATION_HISTORY_KEY))[APPLICATION_HISTORY_KEY]
    if (raw === undefined) return { version: 1, revision: 0, records: [], currentFill: null }
    if (raw?.version !== 1 || !Array.isArray(raw.records) || raw.records.length > 500 || !Number.isSafeInteger(raw.revision)) throw new Error('Saved application history needs review. It has not been reset.')
    return { version: 1, revision: raw.revision, records: raw.records.map(normalizeApplication), currentFill: raw.currentFill || null, activeFills: raw.activeFills || {} }
  }
  async function write(data) {
    data.revision++
    await storage.set({ [APPLICATION_HISTORY_KEY]: data })
    return structuredClone(data)
  }
  function upsert(data, tab) {
    const url = canonicalApplicationUrl(tab.url)
    let record = data.records.find(item => item.url === url)
    if (!record) {
      if (data.records.length >= 500) throw new Error('Your local tracker has reached 500 jobs. Remove older local records before saving more.')
      const details = inferJobDetails(tab.url, tab.title)
      record = normalizeApplication({ id: makeId(), url, title: details.company ? details.title : tab.title, company: details.company,
        status: 'saved', source: 'extension', createdAt: now(), updatedAt: now(), revision: 0 })
      data.records.unshift(record)
    }
    return record
  }
  return {
    read,
    save: tab => serial(async () => {
      const data = await read(); const existing = data.records.find(item => item.url === canonicalApplicationUrl(tab.url))
      const record = upsert(data, tab)
      if (!existing) await write(data)
      return { application: structuredClone(record), duplicate: Boolean(existing) }
    }),
    update: (id, status, expectedRevision, confirmed = false) => serial(async () => {
      const data = await read(); const record = data.records.find(item => item.id === id)
      if (!record) throw new Error('This application is no longer in your local tracker.')
      if (record.revision !== expectedRevision) throw new Error('This application changed in another Orbit window. Refresh before changing its status.')
      if (status === 'user_confirmed_submitted' && confirmed !== true) throw new Error('Confirm that you submitted this application yourself.')
      Object.assign(record, applicationPayload({ ...record, status, submissionSource: confirmed ? 'user_confirmation' : null }), { revision: record.revision + 1, updatedAt: now() })
      await write(data); return { application: record }
    }),
    // Personal correction of display metadata. Status and submission evidence are untouched.
    updateDetails: (id, details, expectedRevision) => serial(async () => {
      const data = await read(); const record = data.records.find(item => item.id === id)
      if (!record) throw new Error('This application is no longer in your local tracker.')
      if (record.revision !== expectedRevision) throw new Error('This application changed in another Orbit window. Refresh before editing it.')
      const company = text(details?.company, 200)
      if (company === record.company) return { application: structuredClone(record), changed: false }
      Object.assign(record, applicationPayload({ ...record, company }), { revision: record.revision + 1, updatedAt: now() })
      await write(data); return { application: structuredClone(record), changed: true }
    }),
    remove: (id, expectedRevision) => serial(async () => {
      const data = await read(); const record = data.records.find(item => item.id === id)
      if (!record || record.revision !== expectedRevision) throw new Error('This application changed. Refresh before removing it.')
      data.records = data.records.filter(item => item.id !== id)
      await write(data); return { removed: true }
    }),
    beginFill: tab => serial(async () => {
      const data = await read(); const record = upsert(data, tab)
      const previousStatus = record.status
      if (record.status !== 'user_confirmed_submitted') record.status = 'in_progress'
      record.revision++; record.updatedAt = now()
      const operation = { id: makeId(), applicationId: record.id, status: 'filling', startedAt: now(), previousStatus, recordRevision: record.revision }
      data.activeFills ||= {}
      data.activeFills[operation.id] = operation
      data.currentFill = operation
      await write(data); return structuredClone(operation)
    }),
    // What the site said about a resume upload after the fill finished: a
    // confirmed upload is counted once; one the site rejected is not counted.
    noteResume: (applicationId, revision, summary) => serial(async () => {
      const data = await read(); const record = data.records.find(item => item.id === applicationId)
      if (!record || record.revision !== revision) return null
      const progress = fillProgress(summary)
      if (record.status === 'user_confirmed_submitted') progress.status = record.status
      Object.assign(record, applicationPayload({ ...record, ...progress, filledFields: summary.fields, filledCount: summary.filled }))
      record.revision++; record.updatedAt = now()
      await write(data); return structuredClone(record)
    }),
    finishFill: (operation, summary, failed = false) => serial(async () => {
      const data = await read()
      if (!data.activeFills?.[operation.id] && !(data.currentFill?.id === operation.id && data.currentFill.status === 'filling')) return
      if (data.activeFills) delete data.activeFills[operation.id]
      const record = data.records.find(item => item.id === operation.applicationId)
      if (record && !failed && summary?.status !== 'no-form') {
        // The fill finished; the application is ready for review only when no
        // required question is still open on the page.
        const progress = fillProgress(summary)
        const status = record.status === 'user_confirmed_submitted' || record.revision !== operation.recordRevision ? record.status : progress.status
        Object.assign(record, applicationPayload({ ...record, filledFields: summary.fields, filledCount: summary.filled,
          remainingCount: progress.remainingCount, status }))
        record.revision++; record.updatedAt = now()
      } else if (record && summary?.status === 'no-form' && record.revision === operation.recordRevision) {
        record.status = operation.previousStatus
        record.revision++; record.updatedAt = now()
      }
      data.currentFill = { ...operation, status: failed ? 'failed' : summary?.status === 'no-form' ? 'no_form' : 'completed',
        filledCount: failed ? 0 : Math.min(1000, count(summary?.filled)), step: failed ? '' : fillStep(summary), finishedAt: now() }
      await write(data); return record
    }),
    recover: () => serial(async () => {
      const data = await read()
      const active = Object.keys(data.activeFills || {}).length > 0
      if (data.currentFill?.status === 'filling' || active) {
        if (data.currentFill?.status === 'filling') data.currentFill = { ...data.currentFill, status: 'interrupted', finishedAt: now() }
        data.activeFills = {}
        await write(data)
      }
    }),
    import: (records, expectedRevision, { replaceExisting = false, checkOwner = async () => {}, withCommit = fn => fn() } = {}) => serial(async () => {
      const data = await read()
      await checkOwner()
      if (data.revision !== expectedRevision) throw new Error('Your local tracker changed. Preview account sync again before importing.')
      let added = 0, replaced = 0, preserved = 0
      for (const raw of records) {
        const item = normalizeApplication(raw)
        const byUrl = data.records.find(record => record.url === item.url)
        const byId = data.records.find(record => record.id === item.id)
        if (byUrl && byId && byUrl !== byId) throw new Error('Account and local job identities conflict. Review the records before importing.')
        const existing = byUrl || byId
        if (existing) {
          // Default downloads preserve local edits. Replacement requires a
          // separate, explicit UI choice and the same preview revision CAS.
          if (!replaceExisting) { preserved++; continue }
          const identity = { id: existing.id, createdAt: existing.createdAt, revision: existing.revision + 1, updatedAt: now() }
          Object.assign(existing, item, identity); replaced++
          continue
        }
        if (data.records.length >= 500) throw new Error('Your local tracker has reached 500 jobs. No account jobs were imported.')
        data.records.push({ ...item, revision: 0 }); added++
      }
      if (added || replaced) await withCommit(async () => {
        // Runs inside both the history queue and account-transition commit
        // queue. Checking before import was queued is not sufficient.
        await checkOwner()
        await write(data)
        await checkOwner()
      })
      else await checkOwner()
      return { added, replaced, preserved }
    })
  }
}
