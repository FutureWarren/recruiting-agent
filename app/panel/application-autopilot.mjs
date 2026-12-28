import { compilePlan, canonicalPostingKey, postingLink, SUPPORTED_SITES } from './autopilot-postings.mjs'
import { postingIdentity, applicationScopeAfterApply } from './application-scope.mjs'
import { readAutopilotDetails, profileReadiness, normalizeAutopilotDetails, comparable, employerRelativeQuestion, AUTOPILOT_DETAILS_KEY } from './autopilot-details.mjs'
import { inferJobDetails, jobTitle } from './application-history.mjs'
import { AUTOFILL_PROFILE_KEY } from './autofill-profile-state.mjs'
import { LANGUAGES_KEY } from './languages-store.mjs'
import { createResumeStore } from './resume-store.mjs'
import { AUTOMATIC_SUBMIT_ALLOWED, CONFIRMED_SUBMIT_ALLOWED } from './store-policy.mjs'
import { endsByAnswering, isIdNumber, pauseKind, pauseText, sameQuestion, shortQuestion, stopNote } from './application-pause.mjs'
import { limit, word } from './server-settings.mjs'
import { applicationAdvanceState, applicationPageBlocker, applicationStepKey } from './application-steps.mjs'

export const AUTOPILOT_KEY = 'orbitApplicationAutopilotV1'
const empty = () => ({ enabled: false, revision: 0, plan: null, jobs: [] })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const hostPattern = url => new URL(url).origin + '/*'
// Autopilot applies only to the jobs in the plan. It does not search for jobs
// itself: they come from the person (or, later, from a job source they choose).
// Jobs a board scan added under an earlier version are no longer part of a plan.
// A job the person handed over from its own tab (Autopilot this application)
// needs no plan entry.
const allowedBy = (plan, job) => Boolean(job.manual) || Boolean(plan?.links.some(link => link.scope === job.scope))
const emptyPlan = () => ({ links: [], submit: false })
const keyForRecord = record => canonicalPostingKey(postingIdentity(record.url))
const sameJob = (a, b) => canonicalPostingKey(a) === canonicalPostingKey(b)
const pending = new Set(['queued', 'applying', 'advancing'])
const retestActive = run => pending.has(run.status) || run.status === 'attention'
const draftRecord = r => r.status === 'in_progress' || r.status === 'ready_for_review'
const retestTabKey = runId => 'orbitDraftRetestTab:' + runId
// tabs.update can resolve while Chrome still reports the initial about:blank
// document as complete. Only a tab we just created may wait in this state.
const NAVIGATION_RETRY_MS = 3000, NAVIGATION_RETRIES = 3
const droppedNavigation = (tab, entry, at) => Boolean(entry.navigationPending && tab.status !== 'loading' &&
  (!tab.url || tab.url === 'about:blank') && !tab.pendingUrl && (entry.navigationRetries || 0) < NAVIGATION_RETRIES &&
  at - (entry.navigatedAt || entry.checkedAt || entry.startedAt) >= NAVIGATION_RETRY_MS)
const waitingForInitialNavigation = (tab, entry) => Boolean(entry.navigationPending &&
  (!tab.url || tab.url === 'about:blank') && (!tab.pendingUrl || postingIdentity(tab.pendingUrl) === entry.scope))

// Open questions the person can answer once for every queued application that
// asks them. Resume, work history, controls Orbit could not operate, eligibility
// and self-identification stay on the page or in the profile, and so does
// anything that reads as consent: Orbit never agrees for the person. ID numbers
// are never kept. A decision about one employer is kept for that employer only.
const ANSWERABLE = new Set(['unmatched', 'required_open', 'ai_unavailable', 'essay', 'saved_answer', 'decision'])
const CONSENT = /\b(?:consent|agree|acknowledg|certif|attest|terms (?:and|&)|privacy|signature|e-?sign|sign here)/i
const answerable = need => Boolean(String(need?.label || '').trim()) && ANSWERABLE.has(need.why) && !CONSENT.test(need.label) && !isIdNumber(need.label)
const QUEUE_LIMIT = 100
const MANUAL_CONCURRENCY = 5
// An AI draft is named as one: the person reads and edits it before going on.
const CARRY_LIMIT = 40
const GO_ON = { status: 'queued', reason: '', needs: [], pause: '', pauseWhy: '', pausedOn: '', previousStep: '', checkedAt: 0, profileVersion: '' }
// Choices to click on the card: only for what the person may answer to Orbit.
const withAnswers = (job, note) => ({ ...note, asks: note.asks.map(({ options, ...ask }) =>
  options && (job.needs || []).some(need => need.label === ask.label && answerable(need)) ? { ...ask, options } : ask) })
const needLabel = need => need.why === 'ai_draft' ? 'Check the AI draft: ' + need.label : need.label
export function openQuestions(state) {
  const groups = new Map()
  for (const job of state?.jobs || []) {
    if (job.status !== 'attention' || job.claimedAt || !Array.isArray(job.needs)) continue
    for (const need of job.needs) {
      const label = String(need?.label || '').trim()
      if (!answerable(need)) continue
      const key = comparable(label)
      const group = groups.get(key) || { label, scopes: [], ...(need.options?.length ? { options: need.options } : {}) }
      if (!group.scopes.includes(job.scope)) group.scopes.push(job.scope)
      // Two forms with different choices take the answer in the person's words.
      if (JSON.stringify(group.options) !== JSON.stringify(need.options?.length ? need.options : undefined)) delete group.options
      groups.set(key, group)
    }
  }
  return [...groups.values()].sort((a, b) => b.scopes.length - a.scopes.length)
}
const employerFor = job => job ? job.employer || inferJobDetails(job.url, '').company || '' : ''

function draftTabMatches(tab, scope) {
  if (!tab || tab.pendingUrl && postingIdentity(tab.pendingUrl) !== scope) return false
  const url = tab.status === 'loading' && (!tab.url || tab.url === 'about:blank') ? tab.pendingUrl : tab.url
  if (postingIdentity(url) !== scope) return false
  const path = new URL(url).pathname
  return scope.split('|')[1] === 'greenhouse' ? /\/jobs\/\d+\/?$|^\/embed\/job_app\/?$/i.test(path) : /\/apply(?:\/applyManually)?\/?$/i.test(path)
}

export function createApplicationAutopilot(api, applications, { now = Date.now, delay = wait, beforeRetest, onSubmitted, openTab, card, writing } = {}) {
  const local = api.storage.local, session = api.storage.session
  let writes = Promise.resolve(), running
  let manualCursor = 0
  const get = async () => (await local.get(AUTOPILOT_KEY))[AUTOPILOT_KEY] || empty()
  function change(fn) {
    const result = writes.then(async () => {
      const state = await get()
      const value = fn(state)
      await local.set({ [AUTOPILOT_KEY]: state })
      return value
    })
    writes = result.catch(() => {})
    return result
  }

  async function profile() {
    const [base, details, resumes, languages] = await Promise.all([
      local.get(AUTOFILL_PROFILE_KEY), readAutopilotDetails(local), createResumeStore(local).list(), local.get(LANGUAGES_KEY)
    ])
    const facts = base[AUTOFILL_PROFILE_KEY] || {}
    const normalized = JSON.stringify([facts, details, resumes.selected, languages[LANGUAGES_KEY]])
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized))
    const version = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
    return { details, version, ...profileReadiness(facts, details, Boolean(resumes.selected)) }
  }

  function add(state, job, tracked) {
    if (state.jobs.some(previous => sameJob(previous.scope, job.scope))) return
    const started = tracked.has(canonicalPostingKey(job.scope))
    state.jobs.push({ scope: job.scope, url: job.url, source: job.source || '', title: job.title || '', employer: inferJobDetails(job.url, '').company || '',
      location: job.location || '', workMode: job.workMode || '', status: started ? 'skipped' : 'queued',
      reason: started ? 'Tracker already has an application in progress or submitted for this posting.' : '', pages: 0, addedAt: now() })
  }
  async function history() { return (await applications.list()).records || [] }
  async function configure(raw) {
    const plan = compilePlan(raw), ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    const origins = [...new Set(plan.links.map(item => hostPattern(item.url)))]
    if (!await api.permissions.contains({ origins })) throw new Error('Allow access to the selected employer sites first.')
    const tracked = new Set((await history()).filter(record => record.status !== 'saved').map(keyForRecord).filter(Boolean))
    await change(state => {
      if (state.retests?.some(retestActive)) throw new Error('Finish or stop the draft retest before starting a regular plan.')
      // Pasted links join the apply queue: jobs already in it stay there.
      const links = [...(state.plan?.links || [])]
      for (const link of plan.links) if (!links.some(item => item.scope === link.scope)) links.push(link)
      state.enabled = true; state.revision++; state.plan = { links, submit: plan.submit }; delete state.scans
      // Jobs an earlier version's board scan added are not in any list.
      for (const j of state.jobs) {
        if (j.claimedAt || ![...pending, 'attention', 'review'].includes(j.status)) continue
        if (!allowedBy(state.plan, j)) { j.status = 'excluded'; j.reason = 'Not in your apply queue.' }
      }
      for (const link of plan.links) {
        const previous = state.jobs.find(job => job.scope === link.scope)
        if (previous?.status === 'excluded' && !previous.claimedAt) { previous.status = 'queued'; previous.source = ''; previous.reason = '' }
        add(state, link, tracked)
      }
    })
  }
  // Links the person chose (pasted, or from an uploaded list): each one is a
  // job Autopilot applies to, in order. Nothing is searched or guessed.
  async function addLinks(urls) {
    const links = [], seen = new Set()
    // Each entry is a link, or { url, label } with the name the person's list gave it.
    for (const entry of (Array.isArray(urls) ? urls : []).slice(0, 500)) {
      const link = postingLink(String(typeof entry === 'string' ? entry : entry?.url))
      const title = typeof entry?.label === 'string' ? entry.label.replace(/[\s:·—-]+$/, '').slice(0, 200) : ''
      if (!seen.has(canonicalPostingKey(link.scope))) { seen.add(canonicalPostingKey(link.scope)); links.push({ ...link, ...(title ? { title } : {}) }) }
    }
    if (!links.length) throw new Error('Add at least one job link.')
    const ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    const origins = [...new Set(links.map(link => hostPattern(link.url)))]
    if (!await api.permissions.contains({ origins })) throw new Error('Allow access to the selected employer sites first.')
    const tracked = new Set((await history()).filter(record => record.status !== 'saved').map(keyForRecord).filter(Boolean))
    return change(state => {
      if (state.retests?.some(retestActive)) throw new Error('Finish or stop the draft retest before starting a regular plan.')
      state.plan ||= emptyPlan()
      const before = state.jobs.length
      for (const link of links) {
        if (!state.plan.links.some(item => sameJob(item.scope, link.scope))) { const { title, ...planned } = link; state.plan.links.push(planned) }
        const previous = state.jobs.find(job => sameJob(job.scope, link.scope))
        if (previous && ['excluded', 'removed'].includes(previous.status) && !previous.claimedAt) Object.assign(previous, { status: 'queued', source: '', reason: '', reviewOnly: true })
        add(state, link, tracked)
        // A job from the person's list always waits for them at the last step.
        const added = state.jobs.find(job => sameJob(job.scope, link.scope))
        if (added && !added.claimedAt) added.reviewOnly = true
      }
      state.enabled = true
      return { added: state.jobs.length - before }
    })
  }
  // Autopilot this page: the person's own tab, on a job page they opened.
  // Orbit opens the application form if needed and fills it to the end.
  async function takeover(tabId) {
    if (!Number.isInteger(tabId)) throw new Error('Open a job page first.')
    const tab = await api.tabs.get(tabId)
    const scope = postingIdentity(tab.url)
    if (!scope) throw new Error('Autopilot can take over job pages on ' + SUPPORTED_SITES + '. On this page, use Autofill.')
    const ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    if (!await api.permissions.contains({ origins: [hostPattern(tab.url)] })) throw new Error('Allow access to this employer site first.')
    if ((await history()).some(r => r.status === 'user_confirmed_submitted' && keyForRecord(r) === canonicalPostingKey(scope))) throw new Error('Tracker shows this application as submitted.')
    await session.set({ [ownerKey(tab.id)]: scope })
    await keepAwake(tab.id)
    await change(state => {
      if (state.retests?.some(retestActive)) throw new Error('Finish or stop the draft retest first.')
      if (state.jobs.some(job => sameJob(job.scope, scope) && (job.claimedAt || ['confirming', 'submitted'].includes(job.status)))) throw new Error('This posting already has a submission attempt. Check the employer portal.')
      const previous = state.jobs.find(job => sameJob(job.scope, scope))
      // A job left mid-way when Autopilot was stopped can be started again.
      if (previous && state.enabled && pending.has(previous.status)) {
        if (previous.tabId === tab.id) return
        throw new Error('This application is already running in another tab.')
      }
      state.jobs = state.jobs.filter(job => !sameJob(job.scope, scope))
      state.plan ||= emptyPlan()
      state.enabled = true
      state.jobs.push({ scope, url: tab.url, source: '', title: jobTitle(tab.url, tab.title).slice(0, 200), location: '', workMode: '', manual: true,
        tabId: tab.id, status: 'queued', reason: '', pages: 0, addedAt: now(), startedAt: now(), checkedAt: now() })
    })
  }
  // Confirm and submit: the person checked this one application in its tab
  // and asks Orbit to click its Submit button, once.
  async function confirmSubmit(scope) {
    if (!AUTOMATIC_SUBMIT_ALLOWED && !CONFIRMED_SUBMIT_ALLOWED) throw new Error('Submit this application yourself.')
    const job = (await get()).jobs.find(item => item.scope === scope)
    if (!job || job.status !== 'review' || job.claimedAt) throw new Error('This application is not waiting for your confirmation.')
    if (job.manual) throw new Error('Review and submit this application yourself in its original tab.')
    if (!job.viewedAt) throw new Error('Open this application and check it first.')
    const tab = await owned(job)
    if (!tab) throw new Error('The application tab is closed. Open the posting, check it and submit it yourself.')
    const active = job.applyScope || job.scope
    if (postingIdentity(tab.url) !== active) throw new Error('The tab left this application. Check it and submit it yourself.')
    if ((await history()).some(r => r.status === 'user_confirmed_submitted' && keyForRecord(r) === canonicalPostingKey(job.scope))) throw new Error('Tracker shows this application as submitted.')
    const version = (await profile()).version
    const claim = async () => {
      if ((await profile()).version !== version) return false
      return change(s => {
        const current = s.jobs.find(item => item.scope === scope)
        if (!current || current.status !== 'review' || current.claimedAt || current.tabId !== tab.id ||
            s.jobs.some(other => sameJob(other.scope, scope) && other.claimedAt)) return false
        Object.assign(current, { claimedAt: now(), status: 'confirming', confirmedBy: 'person', reason: 'Submitted at your request. Waiting for the employer’s receipt.' })
        return true
      })
    }
    // Orbit's card is never between the click and the Submit button.
    await tellPage({}, tab)
    const result = await applications.submitApproved(tab.id, active, claim, { confirmed: true })
    if (result.state === 'blocked') {
      const reasons = { required_open: 'A required answer is still open on the page.', validation: 'The page shows an error. Fix it, then confirm again.',
        not_final: 'This page is not the application’s final step yet.', login: 'The page asks you to sign in.', captcha: 'The page asks for a human check.',
        disabled: 'The Submit button is not available yet.', form_changed: 'The page changed. Check it again, then confirm.', not_claimed: 'The application changed before submission.' }
      throw new Error(reasons[result.reason] || result.reason || 'The Submit button could not be verified.')
    }
    return { state: result.state }
  }
  function finishRetest(run, status, reason) {
    const ended = now()
    if (run.activeSince != null) run.activeMs += Math.max(0, ended - run.activeSince)
    Object.assign(run, { status, reason, activeSince: null, finishedAt: ended })
  }
  async function stop() {
    await change(s => {
      s.enabled = false; s.revision++
      for (const run of s.retests || []) if (retestActive(run)) finishRetest(run, 'stopped', 'Draft retest stopped.')
    })
  }

  async function patch(scope, rev, update) {
    return change(s => {
      const j = s.jobs.find(job => job.scope === scope)
      if (!j || !s.enabled || s.revision !== rev || j.claimedAt || !allowedBy(s.plan, j)) return false
      Object.assign(j, update, { progressAt: now() }); delete j.waiting; return true
    })
  }
  // Chrome slows a hidden tab down so far that a fill can look stuck. Once
  // nothing has moved for a while in a tab that is not in front, say so.
  async function noteWaiting(scope, rev) {
    const job = (await get()).jobs.find(item => item.scope === scope)
    if (!job || !pending.has(job.status) || !Number.isInteger(job.tabId)) return
    const tab = await api.tabs.get(job.tabId).catch(() => null)
    const waiting = Boolean(tab) && tab.active === false && now() - (job.progressAt || job.startedAt || now()) >= limit('waitingMs')
    if (waiting !== Boolean(job.waiting)) await change(s => {
      const j = s.jobs.find(item => item.scope === scope)
      if (!j || !s.enabled || s.revision !== rev || !pending.has(j.status)) return
      if (waiting) j.waiting = 'inactive_tab'
      else delete j.waiting
    })
  }
  // Ten seconds for the next page to draw; a site may also reuse its field names.
  const drawing = entry => now() - entry.checkedAt < 10_000 ? entry.previousFields : undefined
  const ownerKey = tabId => 'orbitBackgroundJobTab:' + tabId
  // Chrome's memory saver empties a tab nobody looks at: what was typed is
  // lost, and the tab can come back under another number. Never one of these.
  const keepAwake = tabId => api.tabs.update(tabId, { autoDiscardable: false }).catch(() => {})
  // Chrome gave a tab another number: the application goes with it.
  async function tabReplaced(added, removed) {
    const key = ownerKey(removed), owner = (await session.get(key))[key]
    if (typeof owner === 'string') { await session.set({ [ownerKey(added)]: owner }); await session.remove(key) }
    const state = await get()
    for (const run of state.retests || []) if (run.tabId === removed && (await session.get(retestTabKey(run.id)))[retestTabKey(run.id)] === removed) await session.set({ [retestTabKey(run.id)]: added })
    if (![...state.jobs, ...(state.retests || [])].some(entry => entry.tabId === removed)) return
    await change(s => { for (const entry of [...s.jobs, ...(s.retests || [])]) if (entry.tabId === removed) entry.tabId = added })
    await keepAwake(added)
  }
  // The person closed it. A tab that only vanished may have changed its number.
  async function tabClosed(tabId) {
    const key = ownerKey(tabId)
    if ((await session.get(key))[key] !== undefined) await session.set({ [key]: false })
  }
  // A handed-over tab that vanished without being closed, while exactly one
  // tab shows this very application and belongs to no other: that is the tab.
  async function renumbered(job) {
    if (!job.manual || job.claimedAt) return null
    const active = job.applyScope || job.scope
    const tabs = (await api.tabs.query({ url: hostPattern(job.url) }).catch(() => [])).filter(tab => postingIdentity(tab.pendingUrl || tab.url) === active)
    if (tabs.length !== 1 || (await session.get(ownerKey(tabs[0].id)))[ownerKey(tabs[0].id)] !== undefined) return null
    await tabReplaced(tabs[0].id, job.tabId)
    return tabs[0]
  }
  async function owned(job) {
    if (!Number.isInteger(job.tabId)) return null
    const key = ownerKey(job.tabId), owner = (await session.get(key))[key]
    if (owner !== undefined && owner !== job.scope) return null
    const tab = await api.tabs.get(job.tabId).catch(() => null)
    if (owner === job.scope) return tab || renumbered(job)
    if (!tab) return null
    // Reloading the extension clears the session record. A tab the person
    // handed over is still theirs while it shows this very application; tab
    // numbers are reused, so anything else there is another page.
    const url = tab.pendingUrl || tab.url
    if (!job.manual || job.claimedAt || (postingIdentity(url) !== job.scope && !(job.started && applicationScopeAfterApply(job.scope, url)))) return null
    await session.set({ [key]: job.scope })
    return tab
  }
  async function receipt(job) {
    const tab = await owned(job)
    const confirmed = tab && await applications.submissionReceipt(tab.id, job.applyScope || job.scope).catch(() => false)
    if (!confirmed && tab && now() - job.claimedAt < 90_000) return
    const done = await change(s => {
      const current = s.jobs.find(j => j.scope === job.scope)
      if (current?.status !== 'confirming') return null
      current.status = confirmed ? 'submitted' : 'uncertain'
      current.reason = confirmed ? 'Employer confirmed receipt.' : 'No employer receipt. Check the employer portal before taking further action.'
      current.finishedAt = now()
      return confirmed ? { ...current } : null
    })
    // The employer confirmed it: Tracker records the job as applied.
    if (done) await onSubmitted?.(done)
  }
  async function retry(scope) {
    const job = (await get()).jobs.find(item => item.scope === scope), tab = job && !job.claimedAt ? await owned(job) : null
    // The sign-in left the application behind: open it again. Another job in
    // that tab is the person's own business and stays.
    const at = tab && (tab.pendingUrl || tab.url), back = tab && job.status === 'attention' && !job.manual && !onApplication(job, at) && !postingIdentity(at)
    await change(s => {
      const j = s.jobs.find(item => item.scope === scope)
      if (!s.enabled || !j || !allowedBy(s.plan, j) || j.claimedAt || !['attention', 'review'].includes(j.status)) throw new Error('This application cannot be retried under the active plan.')
      Object.assign(j, GO_ON, { carried: 0 }, back ? { started: false, applyClicks: 0, applyScope: undefined, navigationPending: true, checkedAt: now() } : {})
    })
    if (back) await api.tabs.update(tab.id, { url: job.url })
  }
  const onApplication = (job, url) => Boolean(postingIdentity(url) === job.scope || job.started && applicationScopeAfterApply(job.scope, url))
  // What a page shows, to notice that the person moved it on.
  const stamp = view => [view?.fingerprint || view?.stepKey || '', view?.fields || '', view?.errors?.length || 0, view?.login ? 'login' : view?.captcha ? 'captcha' : ''].join('|')
  const look = tabId => Promise.resolve(applications.inspectPage?.(tabId)).catch(() => null)
  // The application's own page says what Orbit is doing, or what it needs.
  async function tellPage(job, tab) {
    if (!card || !tab || tab.status === 'loading') return
    const note = pending.has(job.status) ? { state: 'working', title: word('working'), text: word('workingText') }
      : job.status === 'attention' ? { state: 'stopped', ...withAnswers(job, stopNote(job)) }
        : job.status === 'review' ? { state: 'ready', title: word('ready'), text: word('readyText') } : null
    await Promise.resolve(card(tab.id, note)).catch(() => {})
  }
  // An application just stopped: remember its page and show the person where.
  async function stopped(scope) {
    const state = await get(), job = state.jobs.find(item => item.scope === scope)
    if (!['attention', 'review'].includes(job?.status) || job.claimedAt) return
    const tab = await owned(job)
    if (!tab) return
    if (job.status === 'review') return tellPage(job, tab)
    const view = await look(tab.id)
    await change(s => { const j = s.jobs.find(item => item.scope === scope); if (j?.status === 'attention') j.pausedOn = stamp(view) })
    if (job.from && !job.manual && Number.isInteger(tab.windowId)) {
      const own = await Promise.resolve(api.windows?.get?.(tab.windowId)).catch(() => null)
      if (own && !own.focused) {
        // Nothing else is being filled there: the page that waits is the one shown.
        if (!state.jobs.some(other => pending.has(other.status))) await api.tabs.update(tab.id, { active: true }).catch(() => {})
        // The window asks for attention without taking the person's place.
        await api.windows.update(tab.windowId, { drawAttention: true }).catch(() => {})
      }
    }
    await tellPage(job, tab)
  }
  // The person signed in, answered or moved the page on: Orbit goes on by itself.
  const lastLook = new Map()
  async function carryOn(job) {
    if (!job.pause || (job.carried || 0) >= CARRY_LIMIT || now() - (lastLook.get(job.scope) || 0) < 1200) return
    lastLook.set(job.scope, now())
    const tab = await owned(job)
    if (!tab || tab.status === 'loading' || tab.discarded || tab.pendingUrl && tab.pendingUrl !== tab.url) return
    await tellPage(job, tab)
    if (!onApplication(job, tab.url)) return
    const view = await look(tab.id)
    if (!view || view.login || view.captcha || view.incomplete || !(view.fields || view.forward || view.review)) return
    const step = String(job.pausedOn || '').split('|')[0], left = Array.isArray(view.open) ? view.open : null
    const needs = job.needs || [], open = left && needs.filter(need => left.some(label => sameQuestion(label, need.label)))
    const moved = Boolean(step) && (view.fingerprint || view.stepKey || '') !== step && !view.errors?.length
    const done = job.pause === 'questions' ? moved || endsByAnswering(needs) && Boolean(open) && !open.length
      : Boolean(job.pausedOn) && stamp(view) !== job.pausedOn && (job.pause !== 'page' || !view.errors?.length)
    if (!done) {
      // Answered ones leave the list at once.
      if (open?.length && open.length < needs.length && endsByAnswering(needs)) await change(s => {
        const j = s.jobs.find(item => item.scope === job.scope)
        if (j?.status === 'attention' && j.needs?.length === needs.length) Object.assign(j, { needs: open, reason: open.map(needLabel).join(' · ') })
      })
      return
    }
    if (writing && await Promise.resolve(writing(tab.id)).catch(() => false)) return
    await change(s => {
      const j = s.jobs.find(item => item.scope === job.scope)
      if (!s.enabled || j?.status !== 'attention' || j.claimedAt || !allowedBy(s.plan, j)) return
      Object.assign(j, GO_ON, { carried: (j.carried || 0) + 1 })
    })
  }
  async function retest(scope, tabId) {
    const records = (await history()).filter(record => sameJob(postingIdentity(record.url), scope))
    if (!records.some(draftRecord) || records.some(r => r.status === 'user_confirmed_submitted')) throw new Error('Choose an existing, unsubmitted Tracker draft.')
    const state = await get()
    const job = state.jobs.find(item => item.scope === scope)
    const link = postingLink(job?.url || records.find(r => postingIdentity(r.url) === scope)?.url)
    if (scope !== link.scope) throw new Error('The posting no longer matches this draft.')
    const ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    if (!await api.permissions.contains({ origins: [hostPattern(link.url)] })) throw new Error('Allow access to this employer site first.')
    let selected
    if (tabId != null) {
      if (!Number.isInteger(tabId)) throw new Error('Choose an open application tab.')
      selected = await api.tabs.get(tabId)
      if (!draftTabMatches(selected, scope)) throw new Error('The selected tab is not this application draft.')
    } else {
      const tabs = (await api.tabs.query({ url: hostPattern(link.url) })).filter(tab => draftTabMatches(tab, scope))
      if (tabs.length > 1) throw new Error('More than one tab contains this draft. Keep the one to continue open and close the duplicate tabs, or choose a specific tab.')
      selected = tabs[0]
    }
    const id = crypto.randomUUID()
    if (selected) await session.set({ [retestTabKey(id)]: selected.id })
    try {
      return await change(s => {
        if (s.enabled) throw new Error('Stop the regular Autopilot plan before retesting a draft.')
        if (s.jobs.some(item => sameJob(item.scope, scope) && (item.claimedAt || ['confirming','submitted','uncertain'].includes(item.status)))) {
          throw new Error('This posting already has a submission attempt. Check the employer portal.')
        }
        const runs = s.retests ||= []
        if (runs.some(run => sameJob(run.scope, scope) && retestActive(run))) throw new Error('This draft already has a retest. Open or resume that run.')
        runs.push({ id, scope, url: link.url, title: job?.title || records.find(draftRecord)?.title || '',
          tabId: selected?.id ?? null, status: 'queued', reason: '', addedAt: now(), startedAt: null, finishedAt: null,
          activeSince: null, activeMs: 0, profileVersion: ready.version, pages: 0, resumes: 0, audits: [] })
        return id
      })
    } catch (error) {
      if (selected) await session.remove(retestTabKey(id))
      throw error
    }
  }
  async function ownedDraft(run) {
    if (!Number.isInteger(run.tabId) || (await session.get(retestTabKey(run.id)))[retestTabKey(run.id)] !== run.tabId) return null
    const tab = await api.tabs.get(run.tabId).catch(() => null)
    return draftTabMatches(tab, run.scope) || tab && waitingForInitialNavigation(tab, run) ? tab : null
  }
  async function openRetest(id) {
    const run = (await get()).retests?.find(r => r.id === id)
    const tab = run && await ownedDraft(run)
    if (!tab) throw new Error('The original draft tab is no longer open.')
    await api.tabs.update(tab.id, { active: true })
  }
  async function resumeRetest(id) {
    const ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    await change(s => {
      const run = s.retests?.find(r => r.id === id)
      if (s.enabled || run?.status !== 'attention') throw new Error('This draft retest cannot be resumed.')
      if (run.profileVersion !== ready.version) throw new Error('The application profile changed. Stop this run and start a new baseline.')
      Object.assign(run, { status: 'queued', finishedAt: null, previousStep: '', reason: '', resumes: run.resumes + 1 })
    })
  }

  async function workRetest(entry, revision) {
    const update = fn => change(s => {
      const run = s.retests?.find(r => r.id === entry.id)
      if (s.enabled || s.revision !== revision || !run || !pending.has(run.status)) return false
      fn(run)
      return true
    })
    const finish = (status, reason) => update(run => finishRetest(run, status, reason))
    const attend = reason => finish('attention', reason)
    try {
      if (entry.activeSince == null && !await update(run => { run.activeSince = now(); run.startedAt ??= run.activeSince })) return
      if ((await profile()).version !== entry.profileVersion) return attend('Your application profile changed during this draft retest.')
      if (!await api.permissions.contains({ origins: [hostPattern(entry.url)] })) return attend('Site access is missing.')
      const records = (await history()).filter(record => sameJob(postingIdentity(record.url), entry.scope))
      if (!records.some(draftRecord) || records.some(r => r.status === 'user_confirmed_submitted')) return finish('stopped', 'Tracker no longer shows an unsubmitted draft.')
      if (entry.tabId == null) {
        const tab = await api.tabs.create({ url: 'about:blank', active: false })
        await session.set({ [retestTabKey(entry.id)]: tab.id })
        await keepAwake(tab.id)
        if (!await update(run => Object.assign(run, { tabId: tab.id, status: 'applying', checkedAt: now(), navigationPending: true }))) { await api.tabs.remove(tab.id); return }
        await api.tabs.update(tab.id, { url: entry.url })
        return
      }
      const tab = await ownedDraft(entry)
      if (!tab) return finish('stopped', 'The draft tab closed or left this posting. Start a new retest for the original draft.')
      if (tab.status === 'loading' || waitingForInitialNavigation(tab, entry)) {
        if (now() - (entry.checkedAt ?? entry.startedAt ?? now()) > limit('loadMs')) return attend('The employer page did not finish loading.')
        // As for a regular job: Chrome can drop a navigation sent to a tab it
        // has just created, leaving it on about:blank. Send it again.
        if (droppedNavigation(tab, entry, now())) {
          if (!await update(run => Object.assign(run, { navigationRetries: (run.navigationRetries || 0) + 1, navigatedAt: now() }))) return
          await api.tabs.update(tab.id, { url: entry.url })
        }
        return
      }
      if (entry.navigationPending && !await update(run => { run.navigationPending = false; delete run.navigationRetries; delete run.navigatedAt })) return
      if (entry.status === 'advancing') {
        const page = await applications.inspectPage(tab.id)
        const progress = applicationAdvanceState(page, entry.previousStep, drawing(entry), entry.previousFields)
        if (progress === 'blocked') return attend('The employer requires attention after continuing.')
        if (progress === 'waiting') {
          if (now() - entry.checkedAt >= limit('sameStepMs')) return attend('The employer stayed on the same step after Continue.')
          return
        }
        if (!await update(run => Object.assign(run, { status: 'applying', pages: run.pages + 1, previousStep: '' }))) return
      }
      if (entry.pages >= limit('maxPages')) return attend(`This application exceeded ${limit('maxPages')} steps.`)
      if (!await update(run => { run.status = 'applying' })) return
      if (typeof beforeRetest !== 'function') return attend('The draft retest submit lock is unavailable.')
      await beforeRetest(tab.id, entry.scope)
      const persist = audit => update(run => {
        const old = run.audits.findIndex(page => page.key === audit.key)
        if (old < 0) run.audits.push(audit)
        else run.audits[old] = audit
      })
      const result = await applications.fillDraftRetest(tab.id, entry.scope, entry.audits, persist)
      const agent = result?.summary?.agent
      if (['ready','review'].includes(agent?.next)) return finish('review', agent.next === 'review' ? 'Stopped at Review. Submit is locked.' : 'Stopped before Submit on this page. Submit is locked.')
      if (agent?.next !== 'continue') return attend(agent?.needs?.map(n => n.label).filter(Boolean).join(' · ') || agent?.reason || 'This page needs attention.')
      const page = await applications.inspectPage(tab.id)
      const step = applicationStepKey(page)
      if (!step || applicationPageBlocker(page) || page.review) return attend('The current step could not be verified.')
      if (!await update(run => Object.assign(run, { status: 'advancing', previousStep: step, previousFields: page.fields, checkedAt: now() }))) return
      await beforeRetest(tab.id, entry.scope)
      if (!await update(() => {})) return
      const moved = await applications.continueAutopilot(tab.id, entry.scope)
      if (!moved?.moved) return attend(moved?.needs?.map(n => n.label).join(' · ') || 'Continue did not advance the draft.')
    } catch (error) {
      await attend(String(error?.message || error).slice(0, 300))
    }
  }
  async function work(job, state, ready) {
    const scope = job.scope, rev = state.revision
    const update = values => patch(scope, rev, values)
    const attend = (reason, needs = [], why = '') => update({ status: 'attention', reason, needs, pause: needs.length ? 'questions' : why === 'person' ? '' : pauseKind(why), pauseWhy: why })
    const asked = list => (list || []).filter(n => n?.label).slice(0, 40).map(n => ({ label: String(n.label).slice(0, 300), why: String(n.why || ''),
      ...(Array.isArray(n.options) && n.options.length ? { options: n.options.slice(0, 8).map(option => String(option).slice(0, 100)) } : {}) }))
    if (!ready.ready) return attend('Update your profile: ' + ready.missing.join(', '), [], 'person')
    if (!await api.permissions.contains({ origins: [hostPattern(job.url)] })) return attend('Site access is missing.', [], 'person')
    if ((await history()).some(r => r.status === 'user_confirmed_submitted' && keyForRecord(r) === canonicalPostingKey(scope))) return update({ status: 'skipped', reason: 'Already submitted in Tracker.' })
    if (job.profileVersion && job.profileVersion !== ready.version) return attend('Your application profile changed. Review the existing draft, then choose Continue.', [], 'person')
    if (!job.profileVersion && !await update({ profileVersion: ready.version })) return
    let tab = await owned(job)
    if (!tab && job.manual) return update({ status: 'stopped', reason: 'The tab you handed to Autopilot was closed.' })
    if (!tab) {
      // Roles started from the website get Orbit's own window.
      tab = await (job.from && openTab ? openTab() : api.tabs.create({ url: 'about:blank', active: false }))
      await session.set({ [ownerKey(tab.id)]: scope })
      await keepAwake(tab.id)
      if (!await update({ tabId: tab.id, status: 'applying', startedAt: job.startedAt || now(), checkedAt: now(), previousStep: '', navigationPending: true })) { await api.tabs.remove(tab.id); return }
      await api.tabs.update(tab.id, { url: job.url })
      return
    }
    // Chrome emptied this tab anyway: load it again and fill the page afresh.
    if (tab.discarded) {
      if (!await update({ tabId: tab.id, status: 'applying', previousStep: '', checkedAt: now() })) return
      await keepAwake(tab.id)
      return api.tabs.reload(tab.id)
    }
    // The application can move to its own address after Orbit's Apply click
    // (same site, provider and company), never to another job.
    const here = url => job.started ? applicationScopeAfterApply(scope, url) : postingIdentity(url) === scope ? scope : null
    if (tab.pendingUrl && !here(tab.pendingUrl)) return attend(pauseText('away'), [], 'away')
    if (tab.status === 'loading' || waitingForInitialNavigation(tab, job)) {
      if (now() - (job.checkedAt || job.startedAt) > limit('loadMs')) return attend('The employer page did not finish loading.')
      // Chrome can drop a navigation sent to a tab it has just created: the tab
      // then stays on about:blank with nothing pending. Send it again.
      if (droppedNavigation(tab, job, now())) {
        if (!await update({ navigationRetries: (job.navigationRetries || 0) + 1, navigatedAt: now() })) return
        await api.tabs.update(tab.id, { url: job.url })
      }
      return
    }
    const active = here(tab.url)
    if (!active) return attend(pauseText('away'), [], 'away')
    if (active !== (job.applyScope || scope) && !await update({ applyScope: active })) return
    // A job added from a bare link takes its name from the page.
    const title = !job.title && tab.title && !/^https?:/i.test(tab.title) ? jobTitle(tab.url, tab.title).slice(0, 200) : ''
    if (title && !await update({ title })) return
    if (job.navigationPending && !await update({ navigationPending: false, navigationRetries: undefined, navigatedAt: undefined })) return
    // On a posting page, open the application form with the posting's own Apply
    // button (Workday asks how to apply next: Orbit chooses Apply Manually).
    if (!job.started) {
      const opened = typeof applications.startApplication === 'function'
        ? await applications.startApplication(tab.id, active).catch(() => ({ state: 'none' })) : { state: 'form' }
      const clicks = (job.applyClicks || 0) + 1
      if (opened.state === 'navigate') {
        if (!await update({ started: true, checkedAt: now() })) return
        await api.tabs.update(tab.id, { url: opened.url })
        return
      }
      if (opened.state === 'clicked') {
        await update({ started: opened.step === 'manual' || clicks >= 3, applyClicks: clicks, checkedAt: now() })
        return
      }
      if (!await update({ started: true })) return
    }
    if (job.status === 'advancing') {
      const view = await applications.inspectPage(tab.id)
      const progress = applicationAdvanceState(view, job.previousStep, drawing(job), job.previousFields)
      if (progress === 'blocked') return attend('The employer requires attention after continuing.')
      if (progress === 'waiting') {
        if (now() - job.checkedAt >= limit('sameStepMs')) return attend('The employer stayed on the same step after Continue.')
        return
      }
      if (!await update({ status: 'applying', pages: job.pages + 1, previousStep: '' })) return
    }
    // Continued on the page it stopped on: it is being filled, not waiting.
    if (job.status === 'queued' && !await update({ status: 'applying' })) return
    if (job.pages >= limit('maxPages')) return attend(`This application exceeded ${limit('maxPages')} steps.`, [], 'person')
    const result = await applications.fillAutopilot(tab.id, active)
    const agent = result?.summary?.agent
    // A single-page app (Workday) can report 'complete' before it draws the
    // form: no field, no button. Give it up to 20 seconds before calling the
    // page unreadable; seen live, Workday's application rendered after ~5 s.
    const nothingSeen = result?.summary && !result.summary.matched && !result.summary.alreadyFilled && !result.summary.filled
    const blank = nothingSeen && agent?.next === 'stopped' && ['no_forward', 'unreadable'].includes(agent.reason) && !agent.done?.length && !agent.needs?.length
    if (blank) {
      const since = job.renderWaitSince ?? now()
      if (now() - since < limit('drawMs')) { if (job.renderWaitSince == null) await update({ renderWaitSince: since }); return }
    }
    // The form drew while the page was being filled (seen live on Ashby with four
    // tabs loading): the rules saw no field, yet questions are open now. Fill
    // this page once more before asking the person.
    const counted = result?.summary?.matched === 0 && result.summary.filled === 0 && result.summary.alreadyFilled === 0
    if (counted && !blank && !agent?.done?.length && agent?.needs?.length && job.renderRetried !== job.pages) {
      await update({ renderRetried: job.pages })
      return
    }
    if (job.renderWaitSince != null && !await update({ renderWaitSince: undefined })) return
    if (!agent || !['ready', 'review', 'continue'].includes(agent.next)) {
      const needs = asked(agent?.needs)
      return attend(needs.map(needLabel).join(' · ') || pauseText(agent?.reason) || agent?.reason || 'The application needs an answer or a readable form.', needs, agent?.reason || '')
    }
    if (agent.next === 'continue') {
      if (!await update({ status: 'applying' })) return
      const view = await applications.inspectPage(tab.id), step = applicationStepKey(view)
      if (!step || applicationPageBlocker(view) || view.review) return attend('Could not verify the current step before continuing.')
      // Persist before clicking, including if Chrome stops in the middle of navigation.
      if (!await update({ status: 'advancing', previousStep: step, previousFields: view.fields, checkedAt: now() })) return
      const move = await applications.continueAutopilot(tab.id, active)
      if (!move?.moved) {
        const needs = asked(move?.needs)
        return attend(needs.map(needLabel).join(' · ') || 'Continue did not advance the application.', needs)
      }
      return
    }
    if (agent.next === 'review' && scope.split('|')[1] === 'workday' && !job.pages && job.status !== 'advancing') {
      return update({ status: 'review', reason: 'This application opened at Review with an existing draft.' })
    }
    // A plan saved by an earlier version may still say submit: true. The store
    // edition ignores it and always leaves the final click to the person.
    // A job the person added (apply queue, list or their own tab) always waits for them.
    if (scope.split('|')[1] === 'optiver' || !AUTOMATIC_SUBMIT_ALLOWED || !state.plan?.submit || job.reviewOnly || job.manual) return update({ status: 'review', viewedAt: undefined, reason: !job.manual && CONFIRMED_SUBMIT_ALLOWED
      ? 'Ready for you to check. Open it, then choose Confirm and submit, or submit it yourself.' : 'Ready for your review. Check it, then submit it yourself.' })
    const claim = async () => {
      if ((await profile()).version !== ready.version) return false
      if ((await history()).some(r => r.status === 'user_confirmed_submitted' && keyForRecord(r) === canonicalPostingKey(scope))) return false
      return change(s => {
        const j = s.jobs.find(item => item.scope === scope)
        if (s.retests?.some(run => retestActive(run) && sameJob(run.scope, scope)) || !s.enabled || !AUTOMATIC_SUBMIT_ALLOWED || !s.plan.submit || !j || s.revision !== rev || !allowedBy(s.plan, j) || j.tabId !== tab.id || s.jobs.some(other => sameJob(other.scope, scope) && other.claimedAt)) return false
        Object.assign(j, { claimedAt: now(), status: 'confirming', reason: 'Waiting for an employer receipt.' })
        return true
      })
    }
    const resultSubmit = await applications.submitApproved(tab.id, active, claim)
    if (resultSubmit.state === 'blocked') await attend(resultSubmit.reason === 'not_claimed'
      ? 'Your Autopilot settings, application history or profile changed before submission.' : resultSubmit.reason || 'The final button could not be verified.')
  }
  async function tick() {
    let state = await get()
    for (const j of state.jobs.filter(j => j.status === 'confirming')) await receipt(j)
    for (const j of state.jobs.filter(j => j.status === 'review' && !j.claimedAt)) await reviewReceipt(j)
    const waiting = state.enabled ? state.jobs.filter(j => j.status === 'attention' && !j.claimedAt) : []
    if (waiting.length) { await Promise.all(waiting.map(j => carryOn(j).catch(() => {}))); state = await get() }
    if (!state.enabled) {
      const retest = state.retests?.find(run => pending.has(run.status))
      if (retest) await workRetest(retest, state.revision)
      return
    }
    const ready = await profile()
    const run = async job => {
      await noteWaiting(job.scope, state.revision)
      const watch = setInterval(() => { void noteWaiting(job.scope, state.revision).catch(() => {}) }, 15_000)
      try { if (card) await tellPage({ ...job, status: 'applying' }, await owned(job)); await work(job, state, ready) }
      catch (error) { await patch(job.scope, state.revision, { status: 'attention', reason: String(error?.message || error).slice(0, 300), needs: [], pause: 'page', pauseWhy: '' }) }
      finally { clearInterval(watch) }
      await stopped(job.scope).catch(() => {})
    }
    const manual = state.jobs.filter(j => j.manual && pending.has(j.status))
    if (manual.length) {
      const offset = manualCursor % manual.length
      const ordered = [...manual.slice(offset), ...manual.slice(0, offset)]
      const batch = ordered.slice(0, MANUAL_CONCURRENCY)
      manualCursor = (offset + batch.length) % manual.length
      await Promise.all(batch.map(run))
      return
    }
    // The legacy link plan remains serial; only explicitly selected tabs run concurrently.
    const job = state.jobs.find(j => pending.has(j.status) && allowedBy(state.plan, j))
    if (job) await run(job)
  }
  function pump() {
    if (!running) running = tick().finally(() => { running = null })
    return running
  }
  async function open(scope) {
    const job = (await get()).jobs.find(j => j.scope === scope)
    if (!job) throw new Error('Unknown job.')
    const tab = await owned(job)
    if (tab) {
      await api.tabs.update(tab.id, { active: true })
      if (Number.isInteger(tab.windowId)) await api.windows?.update(tab.windowId, { focused: true }).catch(() => {})
      // Confirm and submit becomes available once the person has opened it to check.
      if (job.status === 'review') await change(s => { const j = s.jobs.find(item => item.scope === scope); if (j?.status === 'review') j.viewedAt = now() })
      return
    }
    if (job.claimedAt) throw new Error('Check the employer portal for the receipt.')
    const created = await api.tabs.create({ url: job.url, active: true })
    // Watch this tab for the employer's receipt once the person submits.
    if (['review', 'attention'].includes(job.status) && Number.isInteger(created?.id)) {
      await session.set({ [ownerKey(created.id)]: scope })
      await change(s => {
        const current = s.jobs.find(j => j.scope === scope)
        if (current && !current.claimedAt && ['review', 'attention'].includes(current.status)) Object.assign(current, { tabId: created.id, navigationPending: false })
      })
    }
  }

  // The apply queue: jobs the person adds one at a time from a job page.
  async function enqueue(url, { title = '', from = '' } = {}) {
    const link = postingLink(url)
    const ready = await profile()
    if (!ready.ready) throw new Error('Complete your profile first: ' + ready.missing.join(', '))
    if (!await api.permissions.contains({ origins: [hostPattern(link.url)] })) throw new Error('Allow access to this employer site first.')
    const tracked = (await history()).filter(r => r.status !== 'saved' && keyForRecord(r) === canonicalPostingKey(link.scope))
    if (tracked.some(r => r.status === 'user_confirmed_submitted')) throw new Error('Tracker shows you already applied to this job.')
    if (tracked.length) throw new Error('You already started this application. Continue it in its own tab.')
    return change(s => {
      if (s.retests?.some(retestActive)) throw new Error('Finish or stop the draft retest first.')
      const existing = s.jobs.find(j => sameJob(j.scope, link.scope))
      if (existing && (existing.claimedAt || !['excluded', 'skipped'].includes(existing.status))) return { added: false, status: existing.status }
      if (!existing && s.jobs.filter(j => pending.has(j.status) || ['attention', 'review'].includes(j.status)).length >= QUEUE_LIMIT) {
        throw new Error('Your apply queue is full. Finish or remove some applications first.')
      }
      s.plan ||= { links: [], submit: false }
      if (!s.plan.links.some(item => item.scope === link.scope)) s.plan.links.push(link)
      if (!s.enabled) { s.enabled = true; s.revision++ }
      const name = String(title || '').trim().slice(0, 300)
      if (existing) {
        Object.assign(existing, { status: 'queued', reason: '', needs: [], pause: '', carried: 0, source: '', previousStep: '', checkedAt: 0, profileVersion: '', pages: 0, addedAt: now(), reviewOnly: true, ...(name ? { title: name } : {}), ...(from ? { from } : {}) })
      } else {
        add(s, { ...link, title: name }, new Set())
        Object.assign(s.jobs[s.jobs.length - 1], { reviewOnly: true, ...(from ? { from } : {}) })
      }
      return { added: true, status: 'queued' }
    })
  }
  async function remove(scope) {
    const job = (await get()).jobs.find(item => item.scope === scope), tab = card && job ? await owned(job) : null
    const removed = await change(s => {
      const j = s.jobs.find(job => job.scope === scope)
      if (!j) return false
      if (j.claimedAt || j.status === 'confirming') throw new Error('This application is waiting for an employer receipt.')
      s.jobs = s.jobs.filter(job => job !== j)
      if (s.plan) s.plan.links = s.plan.links.filter(item => item.scope !== scope)
      return true
    })
    if (removed && tab) await tellPage({}, tab)
    return removed
  }
  // One answer for every queued application that asks this question. It is
  // saved with the profile's question answers, so later applications reuse it.
  async function answer(label, value) {
    const key = comparable(label), text = String(value ?? '').trim()
    if (!text) throw new Error('Type an answer first.')
    if (text.length > 1000) throw new Error('Keep the answer under 1000 characters.')
    const state = await get()
    const group = openQuestions(state).find(item => comparable(item.label) === key)
    if (!group) throw new Error('This question is no longer open.')
    const choice = group.options?.find(option => comparable(option) === comparable(text))
    if (group.options && !choice) throw new Error('Choose one of the answers.')
    // About the employer, a decision for one application, or too long to know
    // how it ends: kept for these employers only.
    const own = employerRelativeQuestion(key) || key.endsWith('…') || state.jobs.some(j => group.scopes.includes(j.scope) && (j.needs || []).some(need => need.why === 'decision' && comparable(need.label) === key))
    const employers = own
      ? [...new Set(group.scopes.map(scope => employerFor(state.jobs.find(j => j.scope === scope))).filter(Boolean))] : ['']
    if (!employers.length) throw new Error('This question is about the employer. Answer it on the application page.')
    const before = await profile()
    const details = before.details
    const rows = (details.exactAnswers || []).filter(row => !(comparable(row.question) === key && employers.some(name => comparable(row.employer) === comparable(name))))
    for (const employer of employers) rows.push({ question: group.label, answer: choice || text, employer })
    await local.set({ [AUTOPILOT_DETAILS_KEY]: normalizeAutopilotDetails({ ...details, exactAnswers: rows }) })
    const after = await profile()
    return change(s => {
      let resumed = 0, left = 0
      for (const j of s.jobs) {
        if (j.claimedAt) continue
        // Adding an answer changes nothing already on these forms.
        if (pending.has(j.status) && j.profileVersion === before.version) j.profileVersion = after.version
        if (j.status !== 'attention' || !group.scopes.includes(j.scope)) continue
        j.needs = (j.needs || []).filter(need => comparable(need.label) !== key)
        // Other questions of this application can be answered here too: first those.
        const rest = j.needs.filter(answerable).length
        if (rest) { j.reason = j.needs.map(needLabel).join(' · '); left += rest; continue }
        Object.assign(j, GO_ON, { carried: 0 })
        resumed++
      }
      return { resumed, left }
    })
  }
  async function markSubmitted(scope) {
    const job = await change(s => {
      const j = s.jobs.find(item => item.scope === scope)
      if (!j || j.claimedAt || !['review', 'attention'].includes(j.status)) throw new Error('Only an application waiting for you can be marked as submitted.')
      Object.assign(j, { status: 'submitted', reason: 'You submitted this application.', submittedBy: 'person', needs: [], finishedAt: now() })
      return { ...j }
    })
    await onSubmitted?.(job)
  }
  // The person's review walkthrough: one ready application after another.
  async function reviewNext(after = '') {
    const ready = (await get()).jobs.filter(j => j.status === 'review' && !j.claimedAt).sort((a, b) => a.addedAt - b.addedAt)
    if (!ready.length) return null
    const index = ready.findIndex(j => j.scope === after)
    const next = ready[index + 1] || ready[0]
    await open(next.scope)
    return { scope: next.scope, position: ready.indexOf(next) + 1, total: ready.length }
  }
  const lastReceiptCheck = new Map()
  async function reviewReceipt(job) {
    if (now() - (lastReceiptCheck.get(job.scope) || 0) < 3000) return
    lastReceiptCheck.set(job.scope, now())
    const tab = await owned(job)
    if (!tab || tab.status === 'loading') return
    if (!await applications.submissionReceipt(tab.id, job.scope).catch(() => false)) return tellPage(job, tab)
    const done = await change(s => {
      const current = s.jobs.find(j => j.scope === job.scope)
      if (current?.status !== 'review' || current.claimedAt) return null
      Object.assign(current, { status: 'submitted', reason: 'You submitted it. The employer confirmed receipt.', submittedBy: 'person', needs: [], finishedAt: now() })
      return { ...current }
    })
    if (done) { await tellPage(done, tab); await onSubmitted?.(done) }
  }
  // Wakes only while there is something to fill, or a filled application whose
  // tab Orbit watches for the employer's receipt.
  async function isActive() {
    const s = await get()
    return Boolean(s.retests?.some(run => pending.has(run.status))) ||
      s.jobs.some(j => j.status === 'confirming' || s.enabled && (pending.has(j.status) || j.status === 'review' && !j.claimedAt))
  }
  async function hasWork() {
    const s = await get()
    return Boolean(s.retests?.some(run => pending.has(run.status))) || s.jobs.some(j => j.status === 'confirming' || s.enabled && pending.has(j.status))
  }
  async function status() {
    const state = await get()
    return { ...state, questions: openQuestions(state), readiness: await profile().then(({ ready, missing }) => ({ ready, missing })) }
  }
  return { configure, addLinks, takeover, confirmSubmit, stop, pump, retry, open, retest, resumeRetest, openRetest, hasWork, isActive, status,
    enqueue, remove, answer, markSubmitted, reviewNext, tabReplaced, tabClosed }
}
