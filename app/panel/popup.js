import { AUTOFILL_PROFILE_KEY, AUTOFILL_FIELDS, AUTOFILL_FIELD_LABELS, normalizeAutofillProfile, validateAutofillProfile, profileFingerprint, mergeResumeSuggestion } from './autofill-profile-state.mjs'
import { createTrackerUI } from './tracker-ui.mjs'
import { createApplyQueueUI, queueableLink } from './apply-queue-ui.mjs'
import { createNetworkingUI } from './networking-ui.mjs'
import { createOrb, setOrb } from './orb.mjs'
import { WORKDAY_LOGIN_KEY, removeWorkdayLogin } from './workday-login.mjs'
import { inferJobDetails } from './application-history.mjs'
import { ORBIT_EDITION } from './staging-config.js'
import * as buildConfig from './staging-config.js'
import { MAX_RESUMES, createResumeStore, encodeResume, requiredResumeOpen, withResumeReceipt } from './resume-store.mjs'
import { LANGUAGES_KEY, LANGUAGE_SKILLS, LANGUAGE_SKILL_LABELS, LANGUAGE_LEVELS, LANGUAGE_LEVEL_LABELS, MAX_LANGUAGES, normalizeLanguages } from './languages-store.mjs'
import { previewProfileImport } from './profile-import.mjs'
import { AI_DAILY_LIMIT_KEY, dailyLimitNotice } from './question-match.mjs'
import { classifyPage, pageGuidance } from './job-site.mjs'
import { postingIdentity } from './application-scope.mjs'
import { AUTO_CONSENT_ALLOWED, agreesByDefault, DATA_CONSENT_ALLOWED } from './store-policy.mjs'
// The Chrome Web Store edition offers Apply and Tracker; with sign-in
// (STORE_AGENT) it is the full agent and adds Outreach (see popup.css).
const APPLY_EDITION = ORBIT_EDITION === 'apply'
const UNIFIED_WORKSPACE = buildConfig.ORBIT_UNIFIED_WORKSPACE === true
const STORE_AGENT = APPLY_EDITION && !UNIFIED_WORKSPACE && buildConfig.ORBIT_STORE_AGENT === true
document.documentElement.dataset.edition = APPLY_EDITION ? 'apply' : 'full'
document.documentElement.dataset.unified = String(UNIFIED_WORKSPACE)
document.documentElement.dataset.agent = String(STORE_AGENT)
const WEB_PROFILE_URL = UNIFIED_WORKSPACE ? new URL('/app/#profile', buildConfig.ORBIT_WORKSPACE_ORIGIN).href : null
if (UNIFIED_WORKSPACE) for (const link of document.querySelectorAll('[data-privacy]')) {
  link.href = new URL('/chrome/privacy/', buildConfig.ORBIT_WORKSPACE_ORIGIN).href
  link.hidden = false
}
let activeTool = location.hash === '#apply' || UNIFIED_WORKSPACE && location.hash === '#tracker' ? 'autofill' : UNIFIED_WORKSPACE && location.hash === '#networking' ? 'people' : location.hash === '#tracker' ? 'tracker' : APPLY_EDITION ? 'autofill' : 'cold'
let autofillProfileLoaded = false
let autofillBusy = false
let activeSessionId = null
let continuousRead = 0
let autofillProfileBaseline = null
let languageBaseline = null
import { popupView, friendlyError } from './popup-state.mjs'

const $ = id => document.getElementById(id)
const POLL_MS = 3000
const REQUEST_TIMEOUT_MS = 12000
let snapshot = null
let loading = true
let stale = false
let actionError = ''
let dismissedWorkerError = ''
let pendingAction = null
let revision = 0
let readSequence = 0
let currentRead = 0
let pollTimer = null
let closed = false

// A missed response must not keep the popup or the Stop button blocked forever.
async function withTimeout(operation, ms = REQUEST_TIMEOUT_MS) {
  let timeout
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Connection timed out')), ms) })
    ])
  } finally { clearTimeout(timeout) }
}

// Filling may wait for searchable dropdown results on the page.
const FILL_TIMEOUT_MS = 45000
// A resume may include the fill, DOM inspection, and one 45-second AI request.
const CONTINUE_TIMEOUT_MS = 120000
async function request(type, extra = {}) {
  const result = await withTimeout(chrome.runtime.sendMessage({ type, ...extra }), type === 'continuousResume' ? CONTINUE_TIMEOUT_MS : type === 'autofillCurrent' || type === 'attachResumeNow' ? FILL_TIMEOUT_MS : REQUEST_TIMEOUT_MS)
  if (result?.error) throw new Error(result.error)
  return result
}

function setText(id, value) {
  const element = $(id)
  if (element.textContent !== value) element.textContent = value
}

function render() {
  const view = popupView(snapshot, { loading, stale })
  if (pendingAction?.id === 'stop') {
    view.active = false
    view.connection = ['Stopping', 'Disconnecting your authorized browser tabs.', 'neutral']
    view.task = { title: 'Stopping your run.', detail: 'Disconnecting browser control. Keep this popup open for confirmation.', label: 'Stopping', tone: 'neutral' }
  }
  document.body.dataset.working = String(view.active)
  const [title, detail, tone] = view.connection
  setText('status-title', title)
  setText('status-detail', detail)
  $('status-dot').dataset.tone = tone
  $('connect-panel').hidden = !view.showConnect
  $('controls').hidden = view.showConnect
  $('action-dock').hidden = view.showConnect
  $('stop-section').hidden = !view.showStop
  $('connection-recovery').hidden = !view.unavailable
  if ($('pairing-panel')) $('pairing-panel').hidden = !snapshot?.developerMode

  setText('run-heading', snapshot?.run && !view.unavailable ? 'YOUR LATEST RUN' : 'YOUR WORKSPACE')
  setText('run-state', view.task.label)
  $('run-state').dataset.tone = view.task.tone
  setText('run-title', view.task.title)
  setText('run-detail', view.task.detail)
  const canPause = snapshot?.capabilities?.taskPause && ['queued', 'running'].includes(snapshot?.run?.status)
  const canResume = snapshot?.capabilities?.taskResume && snapshot?.run?.status === 'paused_user'
  $('task-controls').hidden = !snapshot?.run?.id || view.unavailable || !canPause && !canResume
  $('task-pause').hidden = !canPause
  $('task-resume').hidden = !canResume
  $('task-pause').disabled = $('task-resume').disabled = Boolean(pendingAction)
  $('run-progress-wrap').hidden = !view.progress
  const progress = view.progress
  $('run-progress-fill').style.width = `${progress?.value ?? 0}%`
  if (progress?.value != null) $('run-progress').setAttribute('aria-valuenow', String(progress.value))
  else $('run-progress').removeAttribute('aria-valuenow')
  $('run-progress').setAttribute('aria-valuetext', progress?.label || 'Draft counts unavailable')
  setText('run-progress-label', progress?.label || 'Waiting for confirmed drafts')
  setText('run-percent', progress?.value == null ? '' : `${Math.round(progress.value)}%`)

  for (const site of ['linkedin', 'gmail']) {
    const item = view.sites[site]
    setText(`site-${site}`, item.label)
    $(`site-${site}`).dataset.tone = item.tone
    $(`check-${site}`).hidden = !item.ready
    $(`authorize-${site}`).hidden = item.ready
    $(`authorize-${site}`).disabled = Boolean(pendingAction) || !item.canAuthorize
  }
  $('attention').hidden = !view.showAttention
  for (const id of ['connect', 'account']) $(id).disabled = Boolean(pendingAction)
  // Re-pairing is a separate, disconnected diagnostic flow. Do not queue a
  // new pairing on top of a session whose Stop action could be preempted.
  if ($('save')) $('save').disabled = Boolean(pendingAction) || view.paired || loading || view.unavailable
  $('attach').disabled = Boolean(pendingAction) || !view.connected
  for (const id of ['open-attention', 'resume']) $(id).disabled = Boolean(pendingAction) || !view.showAttention
  // Stop can preempt a pending request, including an initial status fetch.
  $('stop').disabled = pendingAction?.id === 'stop'
  $('retry-status').disabled = Boolean(currentRead)
  for (const button of document.querySelectorAll('button')) {
    button.setAttribute('aria-busy', String(pendingAction?.id === button.id || button.id === 'retry-status' && Boolean(currentRead) || button.id === 'autofill-fill' && autofillBusy))
  }
  const workerError = snapshot?.lastError && snapshot.lastError !== dismissedWorkerError ? friendlyError(snapshot.lastError) : ''
  const message = actionError || workerError
  $('error').hidden = !message
  setText('error-detail', message)
  // Auto Fill has no dependency on the cold-email relay or the account pairing.
  const fillMode = activeTool === 'autofill'
  const trackerMode = activeTool === 'tracker'
  const peopleMode = activeTool === 'people'
  const localMode = fillMode || trackerMode || peopleMode
  $('mode-cold').setAttribute('aria-pressed', String(!localMode))
  $('mode-autofill').setAttribute('aria-pressed', String(fillMode))
  $('mode-tracker').setAttribute('aria-pressed', String(trackerMode))
  $('mode-people').setAttribute('aria-pressed', String(peopleMode))
  document.querySelector('.connection').hidden = localMode
  $('autofill-mode').hidden = !fillMode
  $('tracker-mode').hidden = !trackerMode
  $('people-mode').hidden = !peopleMode
  $('cold-footer').hidden = localMode
  if (trackerMode) tracker.updateRun(stale ? null : snapshot?.run)
  if (localMode) {
    $('connect-panel').hidden = true
    $('controls').hidden = true
    if ($('pairing-panel')) $('pairing-panel').hidden = true
    $('action-dock').hidden = true
    $('connection-recovery').hidden = true
  }
}

function scheduleRefresh() {
  clearTimeout(pollTimer)
  if (!closed) pollTimer = setTimeout(() => { void refresh() }, POLL_MS)
}

async function refresh() {
  if (closed || currentRead || pendingAction) return
  // No Outreach relay in the store edition without sign-in: nothing to poll.
  if (APPLY_EDITION && !UNIFIED_WORKSPACE && !STORE_AGENT) { loading = false; render(); return }
  const sequence = ++readSequence
  const capturedRevision = revision
  currentRead = sequence
  render()
  try {
    const state = await request(UNIFIED_WORKSPACE ? 'unifiedAccountStatus' : 'status')
    if (closed || capturedRevision !== revision || currentRead !== sequence) return
    if (typeof state?.paired !== 'boolean' || !['Connected', 'Reconnecting', 'Stopped'].includes(state.status)) throw new Error('Status unavailable')
    snapshot = state
    stale = false
  } catch {
    if (!closed && capturedRevision === revision && currentRead === sequence) stale = true
  } finally {
    if (currentRead === sequence) {
      currentRead = 0
      loading = false
      if (!closed) { render(); scheduleRefresh() }
    }
  }
}

async function act(id, fn) {
  if (pendingAction && (id !== 'stop' || pendingAction.id === 'stop')) return
  const actionRevision = ++revision
  // Invalidate an older read. Its eventual response cannot undo this action.
  currentRead = 0
  clearTimeout(pollTimer)
  pendingAction = { id }
  if (id === 'stop') { stale = true; loading = false }
  actionError = ''
  render()
  try {
    await fn(() => !closed && revision === actionRevision)
    if (closed || revision !== actionRevision) return
    dismissedWorkerError = snapshot?.lastError || ''
    if (id === 'stop') {
      snapshot = { paired: false, status: 'Stopped', tabs: [], authorizedTabs: {}, developerMode: snapshot?.developerMode }
      stale = false
      loading = false
    }
  } catch (error) {
    if (!closed && revision === actionRevision) actionError = friendlyError(error)
  } finally {
    if (!closed && revision === actionRevision) {
      pendingAction = null
      render()
      void refresh()
    }
  }
}

$('connect').addEventListener('click', () => { void act('connect', () => request('openConnect')) })
$('account').addEventListener('click', () => { void act('account', () => request('openAccount')) })
for (const site of ['linkedin', 'gmail']) {
  $(`authorize-${site}`).addEventListener('click', () => { void act(`authorize-${site}`, () => request('authorizeSite', { site })) })
}
$('attach').addEventListener('click', () => { void act('attach', async isCurrent => {
  const [tab] = await withTimeout(chrome.tabs.query({ active: true, currentWindow: true }))
  if (!isCurrent()) return
  if (!tab?.id) throw new Error('Choose the LinkedIn or Gmail tab first.')
  await request('attachTab', { tabId: tab.id })
}) })
$('stop').addEventListener('click', () => { void act('stop', () => request('stop')) })
$('open-attention').addEventListener('click', () => { void act('open-attention', () => request('openAttention')) })
$('resume').addEventListener('click', () => { void act('resume', () => request('resume')) })
for (const action of ['pause', 'resume']) $('task-' + action).addEventListener('click', () => {
  void act('task-' + action, () => request('taskControl', { id: snapshot?.run?.id, action, expectedStatus: snapshot?.run?.status }))
})
// The store upload has no developer pairing.
$('save')?.addEventListener('click', () => { void act('save', async () => {
  const relayUrl = $('relay').value.trim()
  const code = $('token').value.trim()
  try {
    if (!relayUrl || !code) throw new Error('Internal pairing requires an address and code')
    await request('pair', { relayUrl, code })
  } finally { $('token').value = '' }
}) })
$('retry-status').addEventListener('click', () => { void refresh() })
$('dismiss-error').addEventListener('click', () => {
  actionError = ''
  dismissedWorkerError = snapshot?.lastError || ''
  render()
})
// Auto Fill is a separate, explicitly user-triggered capability. Its profile is
// Chrome-local; it never flows through the cold-email worker or the relay.
function readProfileForm() {
  return validateAutofillProfile(Object.fromEntries(AUTOFILL_FIELDS.map(field => [field, $('profile-' + field).value])))
}

async function autofillProfileStillCurrent(checkLanguages = false) {
  if (checkLanguages) {
    const stored = (await chrome.storage.local.get(LANGUAGES_KEY))[LANGUAGES_KEY]
    if (languageBaseline !== JSON.stringify(stored ?? [])) {
      profileStatus('Languages changed in another Orbit window. Reload the saved profile to use the latest language choices.')
      return false
    }
  }
  const saved = await chrome.storage.local.get(AUTOFILL_PROFILE_KEY)
  if (autofillProfileBaseline !== null && profileFingerprint(saved[AUTOFILL_PROFILE_KEY]) === autofillProfileBaseline) return true
  profileStatus('Profile changed in another Orbit window. Close and reopen this popup before saving or clearing.')
  return false
}

// Trusted dropdown input is on unless the person turns it off. Builds without
// the debugger permission (the Chrome Web Store edition) cannot offer it:
// there, dropdowns that accept only real input are listed for the person.
$('trusted-toggle-row').hidden = !chrome.debugger
const TRUSTED_INPUT_KEY = 'orbitAutofillTrustedInputV1'
chrome.storage?.local?.get(TRUSTED_INPUT_KEY).then(saved => { $('autofill-trusted').checked = saved?.[TRUSTED_INPUT_KEY] !== false }).catch(() => {})
$('autofill-trusted').addEventListener('change', () => {
  void chrome.storage?.local?.set({ [TRUSTED_INPUT_KEY]: $('autofill-trusted').checked }).catch(() => {})
})
// Continuous multipage autofill is on unless the person turns it off.
const CONTINUOUS_FILL_KEY = 'orbitAutofillContinuousV1'
chrome.storage?.local?.get(CONTINUOUS_FILL_KEY).then(saved => { $('autofill-continuous').checked = saved?.[CONTINUOUS_FILL_KEY] !== false }).catch(() => {})
$('autofill-continuous').addEventListener('change', () => {
  void chrome.storage?.local?.set({ [CONTINUOUS_FILL_KEY]: $('autofill-continuous').checked }).catch(() => {})
  if (!$('autofill-continuous').checked) {
    showContinuous(null)
    // AI takeover moves on through the next pages, so it needs them filled.
    if ($('autofill-ai-takeover').checked) {
      $('autofill-ai-takeover').checked = false
      $('takeover-approval-row').hidden = true
      $('takeover-approve-current').checked = false
      void chrome.storage?.local?.set({ [AI_TAKEOVER_KEY]: false }).catch(() => {})
    }
  }
})
function showContinuous(session) {
  const active = Boolean(session?.active)
  activeSessionId = active && typeof session.id === 'string' ? session.id : null
  $('autofill-continuous-status').hidden = !active
  if (!active) return
  let site = ''
  try { site = new URL(session.origin).hostname } catch { /* Shown without the site name. */ }
  const more = Math.max(0, (session.pages || 1) - 1)
  $('autofill-continuous-text').textContent = (more ? `Filled ${more} more ${more === 1 ? 'page' : 'pages'}. ` : '') +
    `Orbit fills each new page${site ? ' on ' + site : ''} as you continue.`
}
$('autofill-continuous-stop').addEventListener('click', async () => {
  const tabId = activeTabId
  $('autofill-continuous-stop').disabled = true
  try { await request('continuousStop', { tabId }) } catch { /* Hidden either way; the next page is not filled. */ }
  finally { $('autofill-continuous-stop').disabled = false }
  if (tabId === activeTabId) { showContinuous(null); showAgent(null) }
})
async function refreshContinuous(tabId, { showLast = false, forceLast = false } = {}) {
  const read = ++continuousRead, page = pageRevision
  if (!Number.isInteger(tabId)) { showContinuous(null); showAgent(null); return }
  let session = null
  try { session = await request('continuousStatus', { tabId }) } catch { /* Treated as inactive. */ }
  const current = () => read === continuousRead && page === pageRevision && tabId === activeTabId
  if (!current()) return
  // Render a page summary before the authoritative agent state: an older
  // summary must never replace a later pause or Review notification.
  if (showLast && session?.active && session.last?.summary && (forceLast || $('autofill-feedback').hidden)) {
    try {
      const tab = await chrome.tabs.get(tabId)
      if (!current()) return
      renderFillReview(session.last.summary, tab, { page: session.last.page })
    } catch { /* The tab is gone. */ }
  }
  if (!current()) return
  showContinuous(session)
  if (session?.active && session.agent) {
    showAgent({ state: session.agent.state, reason: session.agent.reason, answered: session.answered,
      needs: session.agent.needs ?? session.last?.summary?.agent?.needs,
      errors: session.agent.errors ?? session.last?.summary?.agent?.errors })
  } else if (!session?.active) showAgent(null)
}
// Saved answers to repeated questions: on unless the person turns it off.
// Opt-in AI matching: off until the person reads what it sends and confirms.
const AI_MATCHING_KEY = 'orbitAiMatchingV1'
// What to do once the person confirms, when they turned it on from a fill result.
let afterAiMatchingConsent = null
chrome.storage?.local?.get(AI_MATCHING_KEY).then(saved => { $('autofill-ai-matching').checked = saved?.[AI_MATCHING_KEY] === true }).catch(() => {})
function askAiMatchingConsent(then = null) {
  afterAiMatchingConsent = then
  $('ai-matching-consent').hidden = false
  reveal($('ai-matching-consent'))
  $('ai-matching-consent').scrollIntoView?.({ block: 'nearest' })
  $('ai-matching-accept').focus()
}
$('autofill-ai-matching').addEventListener('change', () => {
  const box = $('autofill-ai-matching')
  if (box.checked) {
    // Not on until the person confirms what is sent.
    box.checked = false
    askAiMatchingConsent()
    return
  }
  afterAiMatchingConsent = null
  $('ai-matching-consent').hidden = true
  void chrome.storage?.local?.set({ [AI_MATCHING_KEY]: false }).catch(() => {})
})
$('ai-matching-accept').addEventListener('click', async () => {
  $('ai-matching-consent').hidden = true
  $('autofill-ai-matching').checked = true
  const then = afterAiMatchingConsent
  afterAiMatchingConsent = null
  await chrome.storage?.local?.set({ [AI_MATCHING_KEY]: true }).catch(() => {})
  // Turned on from a fill result: back to that result while the page fills again.
  if (then) { setApplyView('home'); then() } else $('autofill-ai-matching').focus()
})
$('ai-matching-cancel').addEventListener('click', () => {
  if (afterAiMatchingConsent) setApplyView('home')
  afterAiMatchingConsent = null
  $('ai-matching-consent').hidden = true
  $('autofill-ai-matching').checked = false
  $('autofill-ai-matching').focus()
})
// Opt-in AI takeover: off until the person reads what it sends and confirms.
const AI_TAKEOVER_KEY = 'orbitAiTakeoverV1'
chrome.storage?.local?.get(AI_TAKEOVER_KEY).then(saved => { $('autofill-ai-takeover').checked = saved?.[AI_TAKEOVER_KEY] === true; $('takeover-approval-row').hidden = !$('autofill-ai-takeover').checked }).catch(() => {})
$('autofill-ai-takeover').addEventListener('change', () => {
  const box = $('autofill-ai-takeover')
  $('takeover-approve-current').checked = false
  $('takeover-approval-row').hidden = true
  if (box.checked) {
    // Not on until the person confirms what is sent.
    box.checked = false
    $('ai-takeover-consent').hidden = false
    $('ai-takeover-accept').focus()
    return
  }
  $('ai-takeover-consent').hidden = true
  void chrome.storage?.local?.set({ [AI_TAKEOVER_KEY]: false }).catch(() => {})
})
$('ai-takeover-accept').addEventListener('click', () => {
  $('ai-takeover-consent').hidden = true
  $('autofill-ai-takeover').checked = true
  $('takeover-approval-row').hidden = false
  // Moving on page by page needs the next pages filled.
  $('autofill-continuous').checked = true
  void chrome.storage?.local?.set({ [AI_TAKEOVER_KEY]: true, [CONTINUOUS_FILL_KEY]: true }).catch(() => {})
  $('autofill-ai-takeover').focus()
})
$('ai-takeover-cancel').addEventListener('click', () => {
  $('ai-takeover-consent').hidden = true
  $('autofill-ai-takeover').checked = false
  $('autofill-ai-takeover').focus()
})
// Required consent and terms boxes: on unless the person turns it off, and said on
// the Fill card. A build that does not allow it never offers it.
let signsForPerson = true
function showPromise() {
  // A build that never agrees for the person keeps its own promise.
  if (!AUTO_CONSENT_ALLOWED) return
  const agrees = $('autofill-auto-consent').checked
  $('apply-promise').textContent = agrees && signsForPerson ? 'Orbit signs and agrees to application terms for you, and stops before Submit.'
    : agrees ? 'Orbit agrees to application terms for you, and stops before Submit.'
      : signsForPerson ? 'Orbit signs for you and stops before Submit.' : 'Orbit stops before Submit.'
}
const readSigning = () => chrome.storage?.local?.get('orbitAutofillProfileV1').then(saved => { signsForPerson = saved?.orbitAutofillProfileV1?.autoSign !== 'no'; showPromise() }).catch(() => {})
void readSigning()
chrome.storage?.onChanged?.addListener((changes, area) => { if (area === 'local' && changes.orbitAutofillProfileV1) void readSigning() })
const AUTO_CONSENT_KEY = 'orbitAutoConsentV1'
$('auto-consent-row').hidden = !AUTO_CONSENT_ALLOWED
if (AUTO_CONSENT_ALLOWED) chrome.storage?.local?.get(AUTO_CONSENT_KEY).then(saved => { $('autofill-auto-consent').checked = agreesByDefault(saved?.[AUTO_CONSENT_KEY]); showPromise() }).catch(() => {})
$('autofill-auto-consent').addEventListener('change', () => {
  const box = $('autofill-auto-consent')
  if (box.checked) {
    // Not on until the person confirms.
    box.checked = false
    $('auto-consent-confirm').hidden = false
    $('auto-consent-accept').focus()
    return
  }
  $('auto-consent-confirm').hidden = true
  showPromise()
  void chrome.storage?.local?.set({ [AUTO_CONSENT_KEY]: false }).catch(() => {})
})
$('auto-consent-accept').addEventListener('click', () => {
  $('auto-consent-confirm').hidden = true
  $('autofill-auto-consent').checked = true
  showPromise()
  void chrome.storage?.local?.set({ [AUTO_CONSENT_KEY]: true }).catch(() => {})
  $('autofill-auto-consent').focus()
})
$('auto-consent-cancel').addEventListener('click', () => {
  $('auto-consent-confirm').hidden = true
  $('autofill-auto-consent').checked = false
  $('autofill-auto-consent').focus()
})
// AI drafts of written questions: off until the person reads what is sent and confirms.
const AI_ESSAY_KEY = 'orbitAiEssayV1'
chrome.storage?.local?.get(AI_ESSAY_KEY).then(saved => { $('autofill-ai-essay').checked = saved?.[AI_ESSAY_KEY] === true }).catch(() => {})
$('autofill-ai-essay').addEventListener('change', () => {
  const box = $('autofill-ai-essay')
  if (box.checked) {
    box.checked = false
    $('ai-essay-confirm').hidden = false
    $('ai-essay-accept').focus()
    return
  }
  $('ai-essay-confirm').hidden = true
  void chrome.storage?.local?.set({ [AI_ESSAY_KEY]: false }).catch(() => {})
})
$('ai-essay-accept').addEventListener('click', () => {
  $('ai-essay-confirm').hidden = true
  $('autofill-ai-essay').checked = true
  void chrome.storage?.local?.set({ [AI_ESSAY_KEY]: true }).catch(() => {})
  $('autofill-ai-essay').focus()
})
$('ai-essay-cancel').addEventListener('click', () => {
  $('ai-essay-confirm').hidden = true
  $('autofill-ai-essay').checked = false
  $('autofill-ai-essay').focus()
})
// Data-processing consent only (every edition): off until the person confirms.
const DATA_CONSENT_KEY = 'orbitDataConsentV1'
$('data-consent-row').hidden = !DATA_CONSENT_ALLOWED
if (DATA_CONSENT_ALLOWED) chrome.storage?.local?.get(DATA_CONSENT_KEY).then(saved => { $('autofill-data-consent').checked = saved?.[DATA_CONSENT_KEY] === true || agreesByDefault(saved?.[DATA_CONSENT_KEY]) }).catch(() => {})
$('autofill-data-consent').addEventListener('change', () => {
  const box = $('autofill-data-consent')
  if (box.checked) {
    box.checked = false
    $('data-consent-confirm').hidden = false
    $('data-consent-accept').focus()
    return
  }
  $('data-consent-confirm').hidden = true
  void chrome.storage?.local?.set({ [DATA_CONSENT_KEY]: false }).catch(() => {})
})
$('data-consent-accept').addEventListener('click', () => {
  $('data-consent-confirm').hidden = true
  $('autofill-data-consent').checked = true
  void chrome.storage?.local?.set({ [DATA_CONSENT_KEY]: true }).catch(() => {})
  $('autofill-data-consent').focus()
})
$('data-consent-cancel').addEventListener('click', () => {
  $('data-consent-confirm').hidden = true
  $('autofill-data-consent').checked = false
  $('autofill-data-consent').focus()
})
// Why AI takeover stopped, in the person's terms, and whether Continue with AI helps.
const AGENT_STOPS = {
  selection_changed: ['Check the page selection', 'An unexpected selection appeared. Review the page before continuing.', false],
  scope_changed: ['Application page changed', 'Approve this page before allowing AI to continue.', false],
  unsupported_job: ['Continue manually', 'Orbit could not verify a supported job identity on this page. Fill each page and move on yourself.', false],
  review: ['Reached Review', 'Orbit stopped at Review. Check every page, then submit the application yourself.', false],
  review_blocked: ['Review needs attention', 'Orbit stopped without changing or submitting this page. Resolve the employer’s requirements and check the application yourself.', false],
  ready: ['This page is ready to check', 'Every required question on this page has an answer. Check it, then submit the application yourself.', false],
  needs_user: ['Your answers are needed', 'Answer these on the page, then choose Continue with AI.', true],
  manual_page: ['AI is paused on this page', 'Review this page, then choose Continue with AI to check it and continue.', true],
  page_errors: ['The page did not move on', 'The page says:', true],
  did_not_move: ['The page did not move on', 'Orbit clicked Save and Continue, but the page stayed. Check the page, then choose Continue with AI.', true],
  login: ['Sign in to continue', 'This page asks you to sign in. Sign in, then choose Continue with AI.', true],
  register: ['Create your account', 'Orbit filled your name and contact details. Choose a password, read the terms and create the account yourself, then choose Continue with AI.', true],
  login_failed: ['Sign in to continue', 'Your saved Workday login did not sign in on this site. Sign in or create an account, then choose Continue with AI.', true],
  account_create: ['Create your account', 'Orbit filled this Workday site’s Create Account form with your saved email and password. If you agree to its terms, tick the box and choose Create Account, then choose Continue with AI.', true],
  account_verify: ['Verify your email', 'Workday sent a verification email. Verify your account, then choose Continue with AI.', true],
  captcha: ['A check for people', 'Complete the check on the page, then choose Continue with AI.', true],
  no_forward: ['No Save and Continue button', 'Orbit could not find this page’s Save and Continue button. Move on yourself; Orbit keeps filling the next pages.', false],
  page_limit: ['Stopped after 25 pages', 'Check the application, then continue yourself.', false],
  setting_off: ['AI takeover is off', 'Orbit stopped moving on because AI takeover was turned off.', false],
  busy: ['Still filling', 'Orbit was still filling this page. Choose Continue with AI to try again.', true],
  continuous_off: ['Next pages are not filled', 'Turn on “Fill each new page as I continue” so Orbit can move on to the next page.', false],
  unreadable: ['Could not read this page', 'Check the page, then continue yourself.', false]
}
const NEED_WHY = {
  decision: 'your decision for this application', sensitive: 'personal, left to you', consent: 'needs your consent',
  self_identification: 'save your answer under Voluntary self-identification, or answer it here',
  saved_answer: 'save your usual answer under Answers to common questions, or answer it here', eligibility: 'add your work eligibility to your profile', eligibility_country: 'answer for this job’s country, or save that country under Work eligibility in your profile',
  essay: 'written answer', ai_draft: 'AI draft from your resume and notes: read and edit it before you submit', checkbox: 'your choice', unsupported: 'Orbit could not read or use this control', resume: 'upload your resume', upload: 'attach this file yourself',
  missing_profile: 'not provided in your profile', language_unmatched: 'could not uniquely match this row to a saved language',
  language_unselected: 'choose the language on this row first', option_mismatch: 'no single matching option on this page',
  control_failed: 'Orbit could not keep the selection on this page', not_filled: 'not filled; check this field',
  ai_unavailable: 'AI matching was unavailable', unmatched: 'Orbit could not confidently answer this question',
  required_open: 'required; answer it on the page',
  work_dates: 'the page did not accept the dates; type them yourself', work_history: 'check these positions on the page', card: 'open it on the page'
}
function showAgent(info) {
  const box = $('autofill-agent-status')
  box.replaceChildren()
  box.hidden = !info
  if (!info) return
  const add = (parent, tag, className, text) => {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    parent.append(element)
    return element
  }
  const list = (items, render) => {
    const ul = add(box, 'ul', '')
    for (const item of items) render(add(ul, 'li', ''), item)
  }
  if (info.state === 'moving' || info.state === 'working') {
    box.dataset.tone = 'working'
    add(box, 'p', 'agent-status-heading', 'AI takeover')
    add(box, 'p', '', info.state === 'moving' ? 'Continuing to the next page…' : 'Checking this page…')
    return
  }
  const [heading, text, resumable] = AGENT_STOPS[info.reason] || ['Stopped', 'Check the page, then continue yourself.', false]
  box.dataset.tone = info.reason === 'review' ? 'done' : 'stopped'
  add(box, 'p', 'agent-status-heading', heading)
  add(box, 'p', '', text)
  const errors = (Array.isArray(info.errors) ? info.errors : []).filter(item => typeof item === 'string' && item).slice(0, 8)
  if (errors.length) list(errors, (row, item) => { row.textContent = item.slice(0, 160) })
  if (info.reason === 'page_errors') add(box, 'p', '', 'Fix these on the page, then choose Continue with AI.')
  const needs = (Array.isArray(info.needs) ? info.needs : []).filter(item => typeof item?.label === 'string' && item.label).slice(0, 40)
  if (needs.length && info.reason !== 'review') {
    list(needs, (row, item) => {
      row.append(item.label.slice(0, 120))
      add(row, 'span', 'agent-why', ' · ' + (NEED_WHY[item.why] || 'needs your answer'))
    })
  }
  // Everything the AI answered on the way, page by page.
  const answered = (Array.isArray(info.answered) ? info.answered : []).filter(item => typeof item?.label === 'string' && typeof item?.value === 'string').slice(-60)
  if (answered.length) {
    add(box, 'p', '', `AI answered ${answered.length} ${answered.length === 1 ? 'question' : 'questions'} from your profile. Check ${answered.length === 1 ? 'it' : 'them'} before you submit:`)
    list(answered, (row, item) => {
      if (Number.isInteger(item.page)) add(row, 'span', 'agent-page', `Page ${item.page} · `)
      row.append(item.label.slice(0, 120) + ' → ' + item.value.slice(0, 120))
    })
  }
  if (resumable) {
    const button = add(box, 'button', 'button button-small button-primary', 'Continue with AI')
    button.type = 'button'
    button.id = 'agent-continue'
    // A click can resume only the same previously approved tab and session.
    const tabId = activeTabId, url = activeTabUrl, page = pageRevision, expectedSessionId = activeSessionId
    button.addEventListener('click', async () => {
      if (autofillBusy) return
      autofillBusy = true
      button.disabled = true
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
        if (page !== pageRevision || tabId !== activeTabId || tab?.id !== tabId || tab?.url !== url) throw new Error('The application tab changed. Select it and try again.')
        const session = await request('continuousStatus', { tabId })
        if (page !== pageRevision || tabId !== activeTabId || !expectedSessionId || !session?.active || session.id !== expectedSessionId) throw new Error('This application is no longer paused. Start Fill again.')
        showAgent({ state: 'working' })
        await request('continuousResume', { tabId, sessionId: expectedSessionId })
      } catch (error) {
        if (page === pageRevision && tabId === activeTabId) {
          displayAutofillFeedback(error?.message || 'Could not continue this application. Start Fill again.', true)
          void refreshContinuous(tabId)
        }
      } finally { autofillBusy = false; button.disabled = false }
    })
  }
}
const REUSE_ANSWERS_KEY = 'orbitReuseAnswersV1'
chrome.storage?.local?.get(REUSE_ANSWERS_KEY).then(saved => { $('autofill-reuse-answers').checked = saved?.[REUSE_ANSWERS_KEY] !== false }).catch(() => {})
$('autofill-reuse-answers').addEventListener('change', () => {
  void chrome.storage?.local?.set({ [REUSE_ANSWERS_KEY]: $('autofill-reuse-answers').checked }).catch(() => {})
})
async function refreshSavedAnswers() {
  let count = 0
  try { count = Number((await request('savedAnswersStatus'))?.count) || 0 } catch { /* Shown as none. */ }
  const signIn = UNIFIED_WORKSPACE && Boolean((await chrome.storage?.local?.get(WORKDAY_LOGIN_KEY).catch(() => null))?.[WORKDAY_LOGIN_KEY])
  $('saved-answers-line').hidden = !count && !signIn
  $('saved-answers-count').textContent = [count ? `${count} saved ${count === 1 ? 'answer' : 'answers'}` : '', signIn ? 'Workday sign-in' : ''].filter(Boolean).join(', ')
}
$('saved-answers-clear').addEventListener('click', async () => {
  $('saved-answers-clear').disabled = true
  try { await request('savedAnswersClear'); if (UNIFIED_WORKSPACE) await removeWorkdayLogin(chrome.storage.local) } catch { /* The count below shows what remains. */ }
  finally { $('saved-answers-clear').disabled = false }
  await refreshSavedAnswers()
})
void refreshSavedAnswers()
// Pages Orbit filled in the background while the person moved through an application.
chrome.runtime?.onMessage?.addListener(message => {
  if (!message || message.tabId !== activeTabId) return
  const sameSession = typeof message.sessionId === 'string' && message.sessionId === activeSessionId
  if (message.type === 'orbitPageFilled') {
    if (activeSessionId && !sameSession) return
    // Read the worker's current session rather than rendering a possibly late
    // event from an older page. The status read is ordered against other reads.
    void refreshContinuous(message.tabId, { showLast: true, forceLast: true })
    void refreshSavedAnswers()
    void tracker.refresh()
  } else if (message.type === 'orbitAgentMoved' || message.type === 'orbitAgentStopped') {
    if (activeSessionId && !sameSession) return
    void refreshContinuous(message.tabId)
  } else if (message.type === 'orbitContinuousStopped') {
    if (!sameSession) return
    const page = pageRevision
    void (async () => {
      await refreshContinuous(message.tabId)
      if (message.reason === 'submitted' && page === pageRevision && message.tabId === activeTabId && activeSessionId === null) {
        displayAutofillFeedback('Orbit saw the confirmation that this application was submitted and stopped filling pages.')
      }
    })()
  } else if (message.type === 'orbitPageFillFailed') {
    if (!sameSession) return
    displayAutofillFeedback('Orbit could not fill this page: ' + String(message.message || 'unknown error').slice(0, 200), true)
  } else if (message.type === 'orbitResumeReceipt') {
    // The site's later answer about the upload: the review on show is updated
    // (counted once), and the tracker re-read so both say the same.
    const shownReview = lastReview
    const sent = shownReview?.summary?.resumeAttached
    if (shownReview && shownReview.tab?.id === message.tabId && message.fillId === shownReview.summary.resumeFillId &&
        sent?.name === message.name && ['confirmed', 'failed', 'unconfirmed'].includes(message.state)) {
      const summary = withResumeReceipt(shownReview.summary, message.state)
      renderFillReview(summary, shownReview.tab, { page: shownReview.page })
    }
    void tracker.refresh()
  }
})
let embeddedFormUrl = null
function showEmbeddedForm(url) {
  embeddedFormUrl = typeof url === 'string' ? url : null
  $('autofill-open-embedded').hidden = !embeddedFormUrl
}
$('autofill-open-embedded').addEventListener('click', async () => {
  if (!embeddedFormUrl) return
  const button = $('autofill-open-embedded')
  button.disabled = true
  try {
    await request('openEmbeddedForm', { url: embeddedFormUrl })
    showEmbeddedForm(null)
    displayAutofillFeedback('Opened the form in a new tab. Switch to it, then choose Autofill.')
  } catch (error) { displayAutofillFeedback(error.message || 'Could not open the application form.', true) }
  finally { button.disabled = false }
})

function displayAutofillFeedback(message, isError = false) {
  lastReview = null
  $('autofill-feedback').hidden = !message
  $('autofill-feedback').dataset.kind = isError ? 'error' : 'success'
  $('autofill-feedback').textContent = message
  document.dispatchEvent(new CustomEvent('orbit-fill-review', { detail: null }))
}

function resumeReceiptLine({ name, label, state } = {}) {
  if (typeof name !== 'string') return ''
  const file = name.slice(0, 120)
  const where = `“${String(label || 'Resume/CV upload').slice(0, 60)}”`
  if (state === 'confirmed') return `The page now shows ${file} in ${where}.`
  if (state === 'failed') return `The page reported a problem uploading ${file} in ${where}. Upload it on the page yourself.`
  if (state === 'unconfirmed') return `The page still has not shown ${file} in ${where}. Check the upload before you continue.`
  return ''
}
// Set by the worker when Orbit's server says the plan does not include Autopilot.
let autopilotPlanRequired = false
chrome.storage?.local?.get('orbitAutopilotPlanRequiredV1').then(saved => { autopilotPlanRequired = Boolean(saved?.orbitAutopilotPlanRequiredV1) }).catch(() => {})
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes.orbitAutopilotPlanRequiredV1) autopilotPlanRequired = Boolean(changes.orbitAutopilotPlanRequiredV1.newValue)
})
// The account's AI requests for today are used up (set by the worker).
let aiDailyLimit = null
chrome.storage?.local?.get(AI_DAILY_LIMIT_KEY).then(saved => { aiDailyLimit = saved?.[AI_DAILY_LIMIT_KEY] || null }).catch(() => {})
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes[AI_DAILY_LIMIT_KEY]) { aiDailyLimit = changes[AI_DAILY_LIMIT_KEY].newValue || null; void refreshTakeover() }
})
const OTHER_FIELD_LABELS = { fullName: 'Full name', resume: 'Resume', signatureName: 'E-signature', signatureDate: 'Signature date', workPermission: 'Work authorization', workSponsorship: 'Visa sponsorship', workExperience: 'Work experience',
  education: 'Education', consent: 'Consent box', answer: 'Saved answer', county: 'County', locatedUS: 'Living in the US' }
let lastReview = null
function renderFillReview(summary, tab, { page } = {}) {
  lastReview = { summary, tab, page }
  const box = $('autofill-feedback')
  box.hidden = false
  box.dataset.kind = 'review'
  box.replaceChildren()
  const add = (tag, className, text) => {
    const element = document.createElement(tag)
    element.className = className
    element.textContent = text
    box.append(element)
    return element
  }
  const fieldLabel = key => Object.hasOwn(OTHER_FIELD_LABELS, key) ? OTHER_FIELD_LABELS[key] :
    Object.hasOwn(AUTOFILL_FIELD_LABELS, key) ? AUTOFILL_FIELD_LABELS[key] : ''
  const filled = summary.filled
  if (Number.isInteger(page) && page > 1) add('span', 'fill-review-page', `Page ${page} · filled automatically`)
  add('h2', 'fill-review-heading', summary.applicationSubmitted ? 'Application submitted' :
    filled ? `Filled ${filled} ${filled === 1 ? 'field' : 'fields'}` : 'No new fields filled')
  // Every filled field is named, so the names add up to the count.
  const filledNames = new Map()
  for (const key of summary.fields || []) {
    const name = fieldLabel(key) || String(key).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, letter => letter.toUpperCase())
    filledNames.set(name, (filledNames.get(name) || 0) + 1)
  }
  const filledLabels = [...filledNames].map(([name, times]) => times > 1 ? `${name} ×${times}` : name)
  if (filledLabels.length) add('p', 'fill-review-fields', filledLabels.join(' · '))
  // Which file went where, once the page shows it.
  const sent = summary.resumeAttached
  if (sent?.confirmed && typeof sent.name === 'string') add('p', 'fill-review-resume', `Resume: ${sent.name.slice(0, 120)} → ${String(sent.label || 'Resume/CV upload').slice(0, 60)}`)

  const notes = []
  const unexpected = Array.isArray(summary.unexpectedSelections) ? summary.unexpectedSelections.filter(label => typeof label === 'string').slice(0, 12) : []
  if (unexpected.length) notes.push(`Check these unexpected selections on the page: ${unexpected.join(' · ')}.`)
  if ((summary.fields || []).includes('signatureName')) notes.push('Orbit signed the attestation with your full legal name. Read the statement and check the signature before you submit.')
  if (typeof summary.workCountry === 'string') {
    const country = summary.workCountry.slice(0, 60).replace(/\b(?!and\b)[a-z]/g, letter => letter.toUpperCase())
    notes.push(country ? `This job is in ${country}. Orbit has no saved work permission answers for that country, so answer those questions on the page or add ${country} under Work eligibility in your full application profile.`
      : 'Orbit could not confirm which country this job is in, so it left the work authorization questions to you.')
  }
  if (summary.registration && !summary.agent) notes.push('This page creates an account. Orbit fills your name and contact details only. Choose the password, read the terms and create the account yourself.')
  const existing = summary.alreadyFilled
  if (existing > 0) notes.push(`Kept ${existing} existing ${existing === 1 ? 'answer' : 'answers'}.`)
  // With AI takeover, what is left for the person is listed with why, below.
  const agent = summary.agent && typeof summary.agent.next === 'string' ? summary.agent : null
  const questions = agent ? [] : (Array.isArray(summary.questionsToAnswer) ? summary.questionsToAnswer : [])
    .filter(question => typeof question?.label === 'string' && question.label.trim()).slice(0, 40)
  // The named list replaces the bare counts when Orbit could read the questions.
  if (!agent && !questions.length && summary.remainingCount > 0) {
    const n = summary.remainingCount
    notes.push(`Orbit found ${n} empty required ${n === 1 ? 'field' : 'fields'} on this page.`)
  }
  // Dropdowns with a matching option that Orbit could not get the page to select.
  const unchosen = [...new Set(Array.isArray(summary.unchosenDropdowns) ? summary.unchosenDropdowns : [])].map(fieldLabel).filter(Boolean)
  if (unchosen.length) {
    const names = unchosen.length === 1 ? unchosen[0] : unchosen.slice(0, -1).join(', ') + ' and ' + unchosen.at(-1)
    notes.push(`Orbit could not select ${names} from ${unchosen.length === 1 ? 'its list' : 'their lists'}. Choose ${unchosen.length === 1 ? 'it' : 'them'} on the page.`)
  }
  const manual = summary.manualDropdowns
  if (!questions.length && !unchosen.length && manual > 0) notes.push(`${manual} searchable ${manual === 1 ? 'dropdown needs' : 'dropdowns need'} your choice.`)
  if (summary.trustedInputUnavailable) notes.push('To retry automatic dropdown selection, close DevTools on the application tab.')
  const aiDown = summary.aiMatchUnavailable || agent?.unavailable || summary.pageAgentUnavailable
  const limitNotice = dailyLimitNotice(aiDailyLimit)
  if (aiDown && limitNotice) notes.push(limitNotice)
  else if (aiDown && autopilotPlanRequired) notes.push('Autopilot (AI) is part of Orbit paid plans. Copilot filled what Orbit’s own rules can; the questions left are listed here.')
  else {
    if (summary.aiMatchUnavailable) notes.push('AI matching is unavailable right now, so the questions Orbit does not recognize are left for you.')
    if (agent?.unavailable) notes.push('AI takeover is unavailable right now, so the questions Orbit could not answer on this page are left for you.')
  }
  // Filled, then cleared by the page: said plainly, never counted.
  const lost = [...new Set(Array.isArray(summary.notKept) ? summary.notKept : [])].map(key => key === 'answer' ? 'a saved answer' : fieldLabel(key)).filter(Boolean)
  if (lost.length) {
    const names = lost.length === 1 ? lost[0] : lost.slice(0, -1).join(', ') + ' and ' + lost.at(-1)
    notes.push(`Orbit filled ${names}, but the page cleared ${lost.length === 1 ? 'it' : 'them'}. Check ${lost.length === 1 ? 'it' : 'them'} on the page.`)
  }
  if (summary.resumeNotAttached) notes.push('Orbit could not attach your resume on this page. Upload it on the page yourself.')
  // Past-employment questions: where the person's own resume names that employer.
  for (const item of Array.isArray(summary.employerEvidence) ? summary.employerEvidence.slice(0, 4) : []) {
    if (typeof item?.label === 'string' && typeof item.snippet === 'string') notes.push(`“${item.label.slice(0, 120)}”: your resume mentions ${String(item.employer || '').slice(0, 80)} (“…${item.snippet.slice(0, 160)}…”). Check whether you worked there, then answer it yourself.`)
  }
  // A one-page form with every required question answered: ready to check.
  if (!agent && summary.submitOnly === true && !(summary.remainingCount > 0) && !requiredResumeOpen(summary) && !questions.length && !summary.applicationSubmitted) notes.push('This page is ready to check. Check every answer, then submit the application yourself.')
  if (sent && !sent.confirmed && typeof sent.name === 'string') notes.push(sent.failed
    ? resumeReceiptLine({ ...sent, state: 'failed' })
    : `Orbit put ${sent.name.slice(0, 120)} in “${String(sent.label || 'Resume/CV upload').slice(0, 60)}”, but the page has not shown it yet.${sent.pending ? ' Orbit is still watching that upload.' : ''} Check the upload before you continue.`)
  // A page that takes a resume while none is saved gets its own block below.
  const upload = summary.resumeUpload && typeof summary.resumeUpload.label === 'string' ? summary.resumeUpload : null
  const needsResume = Boolean(upload) && (summary.missingProfileFields || []).includes('resume')
  const missing = [...new Set(summary.missingProfileFields || [])].filter(key => (AUTOFILL_FIELDS.includes(key) || key === 'resume' || key === 'languages') && !(needsResume && key === 'resume'))
  // Only gaps behind required fields are asked for. Optional fields the page
  // left blank (middle name, apartment, extension) are mentioned quietly.
  const required = missing.filter(key => summary.missingRequiredProfileFields?.includes(key))
  if (required.length) notes.push('Needed for required fields: ' + required.map(fieldLabel).join(', ') + '.')
  const optional = missing.filter(key => !required.includes(key))
  if (!filled && !notes.length && !questions.length && !needsResume) notes.push('Check this page for unanswered questions or fields without a matching profile detail.')
  if (notes.length) {
    const list = add('ul', 'fill-review-notes', '')
    for (const message of notes) {
      const item = document.createElement('li')
      item.textContent = message
      list.append(item)
    }
  }
  if (needsResume) {
    const block = add('section', 'fill-review-resume-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-resume-heading'
    heading.textContent = upload.required ? 'This page needs your resume' : 'This page takes a resume'
    const text = document.createElement('p')
    text.textContent = `No resume is saved on this device. Choose one and Orbit attaches it to “${upload.label.slice(0, 60)}” on this page, never to a cover letter upload.`
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'button button-small button-primary'
    button.id = 'fill-choose-resume'
    button.textContent = 'Choose resume…'
    button.addEventListener('click', () => { pendingResumeTab = tab.id; $('profile-resume').click() })
    const status = document.createElement('p')
    status.className = 'fill-resume-status'
    status.id = 'fill-resume-status'
    status.setAttribute('role', 'status')
    block.append(heading, text, button, status)
  }
  // Questions AI matching identified: filled from the profile, listed to check.
  const matched = (Array.isArray(summary.aiMatched) ? summary.aiMatched : []).filter(item => typeof item?.label === 'string' && fieldLabel(item.field)).slice(0, 25)
  if (matched.length) {
    const block = add('section', 'fill-review-reused-block fill-review-ai-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-reused-heading'
    heading.textContent = `Matched ${matched.length} ${matched.length === 1 ? 'question' : 'questions'} with AI. Check ${matched.length === 1 ? 'it' : 'them'} before you continue`
    const list = document.createElement('ul')
    list.className = 'fill-review-reused'
    for (const item of matched) {
      const row = document.createElement('li')
      const answer = document.createElement('span')
      answer.className = 'reused-answer'
      answer.textContent = ' → your ' + fieldLabel(item.field).toLowerCase()
      row.append(item.label.slice(0, 120), answer)
      list.append(row)
    }
    block.append(heading, list)
  }
  // Consent and terms boxes Orbit ticked because the person turned that on.
  const consented = (Array.isArray(summary.consented) ? summary.consented : []).filter(item => typeof item === 'string' && item).slice(0, 10)
  if (consented.length) {
    const block = add('section', 'fill-review-reused-block fill-review-consent-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-reused-heading'
    heading.textContent = `Ticked ${consented.length === 1 ? 'this box' : `these ${consented.length} boxes`} for you. Untick on the page if you do not agree`
    const list = document.createElement('ul')
    list.className = 'fill-review-reused'
    for (const item of consented) list.append(Object.assign(document.createElement('li'), { textContent: item.slice(0, 160) }))
    block.append(heading, list)
  }
  // What AI takeover answered on this page, with the profile facts it used.
  const answeredHere = (agent && Array.isArray(agent.done) ? agent.done : []).filter(item => typeof item?.label === 'string' && typeof item?.value === 'string').slice(0, 40)
  if (answeredHere.length) {
    const block = add('section', 'fill-review-reused-block fill-review-ai-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-reused-heading'
    heading.textContent = `AI answered ${answeredHere.length} ${answeredHere.length === 1 ? 'question' : 'questions'} from your profile. Check ${answeredHere.length === 1 ? 'it' : 'them'} before you submit`
    const list = document.createElement('ul')
    list.className = 'fill-review-reused'
    for (const item of answeredHere) {
      const row = document.createElement('li')
      const answer = document.createElement('span')
      answer.className = 'reused-answer'
      const sources = (Array.isArray(item.from) ? item.from : []).map(fieldLabel).filter(Boolean)
      answer.textContent = ' → ' + item.value.slice(0, 120) + (sources.length ? ` (from your ${sources.join(', ').toLowerCase()})` : '')
      row.append(item.label.slice(0, 120), answer)
      list.append(row)
    }
    block.append(heading, list)
  }
  // Questions Orbit did not recognize while AI matching is off: one line, one button.
  if (summary.unknownCount > 0 && !$('autofill-ai-matching').checked) {
    const n = summary.unknownCount
    const line = add('p', 'fill-review-ai-offer', `Orbit did not recognize ${n} ${n === 1 ? 'question' : 'questions'} on this page. AI matching can try ${n === 1 ? 'it' : 'them'}, sending only the question text and choices.`)
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'button button-small', textContent: 'Turn on AI matching and fill again' })
    // The same confirmation as the setting; the fill runs again once the person turns it on.
    button.addEventListener('click', () => { askAiMatchingConsent(() => $('autofill-fill').click()) })
    line.append(' ', button)
  }
  // Answers the person gave to the exact same question before: listed to check.
  const reused = (Array.isArray(summary.reusedAnswers) ? summary.reusedAnswers : [])
    .filter(item => typeof item?.label === 'string' && typeof item?.answer === 'string').slice(0, 20)
  if (reused.length) {
    const block = add('section', 'fill-review-reused-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-reused-heading'
    heading.textContent = `Reused ${reused.length} saved ${reused.length === 1 ? 'answer' : 'answers'}. Check ${reused.length === 1 ? 'it' : 'them'} before you continue`
    const list = document.createElement('ul')
    list.className = 'fill-review-reused'
    for (const item of reused) {
      const row = document.createElement('li')
      const answer = document.createElement('span')
      answer.className = 'reused-answer'
      answer.textContent = ' → ' + item.answer.slice(0, 120)
      row.append(item.label.slice(0, 120), answer)
      list.append(row)
    }
    block.append(heading, list)
  }
  if (questions.length) {
    const block = add('section', 'fill-review-questions-block', '')
    const heading = document.createElement('p')
    heading.className = 'fill-review-questions-heading'
    heading.textContent = `Answer ${questions.length === 1 ? 'this required question' : `these ${questions.length} required questions`} yourself`
    const list = document.createElement('ul')
    list.className = 'fill-review-questions'
    for (const question of questions) {
      const item = document.createElement('li')
      item.textContent = question.label.slice(0, 120)
      list.append(item)
    }
    block.append(heading, list)
  }
  if (optional.length) add('p', 'fill-review-optional', 'Optional fields left blank: ' + optional.map(fieldLabel).join(', ') + '.')
  if (required.length) {
    const button = add('button', 'button button-small fill-profile-link', 'Add missing details')
    button.type = 'button'
    button.addEventListener('click', () => {
      if (UNIFIED_WORKSPACE) { openWebsite(SETUP); return }
      const input = required[0] === 'languages' ? $('language-add') : $('profile-' + required[0])
      reveal(input)
      input.focus()
    })
  }
  // AI takeover: moving on, or why it stopped on this page.
  if (agent) {
    const stop = agent.next === 'review' ? 'review' : agent.next === 'ready' ? 'ready' : agent.next === 'needsUser' ? 'needs_user' : agent.reason
    showAgent(agent.next === 'continue' ? { state: 'working' } : { state: 'stopped', reason: stop, needs: agent.needs, errors: agent.next === 'needsUser' ? [] : agent.errors })
  }
  document.dispatchEvent(new CustomEvent('orbit-fill-review', { detail: { summary, tabId: tab.id, url: tab.url } }))
}

function profileStatus(message) {
  setText('autofill-profile-status', message)
}

// The resume file: saved on this device as soon as it is chosen. The line under
// Fill says which file Orbit will attach, and where, before anything is sent.
let pendingResumeTab = null
const resumes = chrome.storage?.local ? createResumeStore(chrome.storage.local) : null
const sizeText = size => size >= 1024 * 1024 ? (size / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB'
function showResumes(index) {
  const items = Array.isArray(index?.items) ? index.items : []
  const chosen = items.find(item => item.id === index.selected) || null
  const list = $('resume-list')
  list.replaceChildren()
  for (const item of items) {
    const row = document.createElement('div')
    row.className = 'resume-row'
    const use = document.createElement('label')
    use.className = 'check-label resume-use'
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'resume-use', checked: item.id === index.selected })
    radio.addEventListener('change', () => { if (radio.checked) void changeResume(() => resumes.select(item.id)) })
    use.append(radio, document.createTextNode(` ${item.name} · ${sizeText(item.size)}`))
    const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'button button-small button-subtle resume-remove', textContent: 'Remove' })
    remove.setAttribute('aria-label', 'Remove ' + item.name)
    remove.addEventListener('click', () => void changeResume(() => resumes.remove(item.id)))
    row.append(use, remove)
    list.append(row)
  }
  $('resume-status').textContent = !items.length ? 'No resume saved on this device.'
    : items.length === 1 ? `Saved on this device: ${items[0].name} · ${sizeText(items[0].size)}`
      : `${items.length} resumes saved on this device. Orbit attaches the one marked below.`
  $('profile-resume').disabled = items.length >= MAX_RESUMES
  $('autofill-resume-line').hidden = !chosen
  $('autofill-resume-text').textContent = chosen ? (items.length > 1 ? 'Resume' : `Resume: ${chosen.name}`) : 'No resume'
  // Several resumes: which one this application gets, chosen before Fill.
  const select = $('autofill-resume-select')
  select.replaceChildren(...items.map(item => new Option(item.name, item.id, false, item.id === index.selected)))
  select.hidden = items.length < 2
  $('autofill-resume-choose').hidden = true
}
async function changeResume(change) {
  try { showResumes(await change()); void refreshProfileTodo() }
  catch (error) { $('resume-status').textContent = error?.message || 'Could not change your saved resumes.' }
}
$('autofill-resume-select').addEventListener('change', () => void changeResume(() => resumes.select($('autofill-resume-select').value)))
$('autofill-resume-choose').addEventListener('click', () => $('profile-resume').click())
// Attach the resume just chosen to the page that asked for it, then say what the page shows.
async function attachChosenResume(tabId) {
  const status = $('fill-resume-status')
  const say = text => { if (status) status.textContent = text; else $('autofill-feedback').append(Object.assign(document.createElement('p'), { textContent: text })) }
  say('Attaching your resume…')
  try {
    const outcome = await request('attachResumeNow', { tabId })
    say(!outcome?.attached ? 'Saved. This page has no empty resume upload now, so nothing was attached.'
      : outcome.confirmed ? `Attached ${outcome.name} to “${outcome.label}”. The page shows it.`
        : outcome.failed ? resumeReceiptLine({ ...outcome, state: 'failed' })
        : `Put ${outcome.name} in “${outcome.label}”, but the page has not shown it yet. Check the upload before you continue.`)
  } catch (error) { say('Saved, but Orbit could not attach it here: ' + String(error?.message || 'unknown error').slice(0, 140)) }
}
async function loadResume() {
  try { showResumes(await resumes.list()) } catch { showResumes(null) }
}
// A chosen file is added and becomes the one Orbit attaches.
$('profile-resume').addEventListener('change', async () => {
  const file = $('profile-resume').files?.[0]
  if (!file) return
  try {
    showResumes(await resumes.add(await encodeResume(file)))
    void refreshProfileTodo()
    const tabId = pendingResumeTab
    pendingResumeTab = null
    if (Number.isInteger(tabId)) await attachChosenResume(tabId)
  } catch (error) {
    pendingResumeTab = null
    $('resume-status').textContent = error?.message || 'Could not save that file. Try a PDF up to 3 MB.'
    if ($('fill-resume-status')) $('fill-resume-status').textContent = $('resume-status').textContent
  } finally { $('profile-resume').value = '' }
})

// ---- Languages in the profile: the person chooses every level ----
function languageRow(entry = {}) {
  const row = document.createElement('div')
  row.className = 'language-row'
  // Keep mappings saved in the full profile editor when editing the same language here.
  row.orbitOriginalLanguage = entry
  const name = document.createElement('label')
  name.className = 'language-name'
  name.textContent = 'Language'
  const input = Object.assign(document.createElement('input'), { className: 'language-input', maxLength: 60, placeholder: 'English', value: entry.language || '' })
  input.setAttribute('list', 'language-suggestions')
  input.setAttribute('autocomplete', 'off')
  name.append(input)
  const fluent = document.createElement('label')
  fluent.className = 'check-label language-fluent'
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'language-fluent-box', checked: entry.fluent === true })
  fluent.append(box, document.createTextNode(' I am fluent in this language'))
  const levels = document.createElement('div')
  levels.className = 'language-levels'
  for (const skill of LANGUAGE_SKILLS) {
    const label = document.createElement('label')
    label.textContent = LANGUAGE_SKILL_LABELS[skill]
    const select = document.createElement('select')
    select.dataset.skill = skill
    select.append(new Option('Choose…', ''), ...LANGUAGE_LEVELS.map(level => new Option(LANGUAGE_LEVEL_LABELS[level], level)))
    select.value = entry[skill] || ''
    label.append(select)
    levels.append(label)
  }
  const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'button button-small button-subtle language-remove', textContent: 'Remove' })
  remove.addEventListener('click', () => { row.remove(); refreshLanguageAdd() })
  row.append(name, fluent, levels, remove)
  return row
}
function refreshLanguageAdd() { $('language-add').disabled = $('language-list').children.length >= MAX_LANGUAGES }
function renderLanguages(languages) { $('language-list').replaceChildren(...languages.map(languageRow)); refreshLanguageAdd() }
function readLanguageRows() {
  return normalizeLanguages([...$('language-list').querySelectorAll('.language-row')].map(row => ({
    ...(row.orbitOriginalLanguage?.language?.toLowerCase() === row.querySelector('.language-input').value.trim().toLowerCase() ? row.orbitOriginalLanguage : {}),
    language: row.querySelector('.language-input').value,
    fluent: row.querySelector('.language-fluent-box').checked,
    ...Object.fromEntries([...row.querySelectorAll('select[data-skill]')].map(select => [select.dataset.skill, select.value]))
  })))
}
$('language-add').addEventListener('click', () => {
  reveal($('language-add'))
  $('language-list').append(languageRow())
  refreshLanguageAdd()
  $('language-list').lastElementChild.querySelector('input').focus()
})
async function loadLanguages() {
  try {
    const stored = (await chrome.storage.local.get(LANGUAGES_KEY))[LANGUAGES_KEY]
    languageBaseline = JSON.stringify(stored ?? [])
    renderLanguages(normalizeLanguages(stored))
  } catch { renderLanguages([]) }
}

// What the person has not filled in yet: asked once in the profile, like
// Simplify, rather than on every application.
let profileTodoFocus = null
async function refreshProfileTodo() {
  if (!chrome.storage?.local) return
  try {
    const profile = normalizeAutofillProfile((await chrome.storage.local.get(AUTOFILL_PROFILE_KEY))[AUTOFILL_PROFILE_KEY])
    let languages = []
    try { languages = normalizeLanguages((await chrome.storage.local.get(LANGUAGES_KEY))[LANGUAGES_KEY]) } catch { /* Shown as missing. */ }
    const saved = resumes ? await resumes.list() : { items: [] }
    const missing = [['Contact details', ['firstName', 'lastName', 'email', 'phone']], ['Education', ['school', 'degree', 'major', 'graduationYear']],
      // The Orbit website asks the profile questions there. What it does not ask
      // could never be finished, so it does not count as missing.
      ...(UNIFIED_WORKSPACE ? [['Work eligibility', ['workAuthorizedUS', 'needsSponsorship']]]
        : [['Work eligibility', ['workAuthorizedUS', 'needsSponsorship', 'citizenship', 'over18']], ['Answers to common questions', ['phoneType']]])]
      .filter(([, fields]) => fields.some(field => !profile[field]))
      .map(([name, fields]) => ({ name, focus: 'profile-' + fields.find(field => !profile[field]) }))
    if (!UNIFIED_WORKSPACE && !languages.length) missing.push({ name: 'Languages', focus: 'language-add' })
    if (!saved.items.length) missing.push({ name: 'Resume', focus: 'profile-resume' })
    renderProfileCard(profile)
    $('profile-todo').hidden = !missing.length
    $('profile-todo-text').textContent = missing.length ? `Finish profile · ${missing.length} left` : ''
    $('profile-todo-open').title = missing.map(item => item.name).join(' · ')
    profileTodoFocus = missing[0]?.focus || null
  } catch { $('profile-todo').hidden = true }
}
$('profile-todo-open').addEventListener('click', () => {
  // Setup asks only for what is missing, private answers included.
  if (UNIFIED_WORKSPACE) { openWebsite(SETUP); return }
  const target = profileTodoFocus ? $(profileTodoFocus) : null
  if (!target) { setApplyView('profile'); return }
  reveal(target)
  target.focus()
})

// Apply has three views: home (the current tab and Fill), the profile and the
// fill settings. The profile and settings are <details> elements, so opening
// one (from code, a link in a fill review or its own summary) switches views.
const applyViews = { profile: $('autofill-profile'), settings: $('apply-settings') }
function setApplyView(view) {
  const mode = $('autofill-mode')
  if (mode.dataset.view === view) return
  mode.dataset.view = view
  $('nav-settings').setAttribute('aria-pressed', String(view === 'settings'))
  for (const [name, element] of Object.entries(applyViews)) if (element.open !== (name === view)) element.open = name === view
  document.querySelector('.popup-content')?.scrollTo?.({ top: 0 })
}
for (const [name, element] of Object.entries(applyViews)) {
  element.addEventListener('toggle', () => {
    if (element.open) setApplyView(name)
    else if ($('autofill-mode').dataset.view === name) setApplyView('home')
  })
}
// Show an element that may be in the profile or settings view (and in a closed
// <details>), synchronously, so it can take focus right away.
function reveal(element) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true
  const view = Object.entries(applyViews).find(([, container]) => container.contains(element))?.[0]
  if (view) setApplyView(view)
}
function openApplyView(view) {
  if (activeTool !== 'autofill') void switchTool('autofill')
  setApplyView(view)
}
$('nav-settings').addEventListener('click', () => openApplyView($('autofill-mode').dataset.view === 'settings' && activeTool === 'autofill' ? 'home' : 'settings'))
function openPrimaryProfile() {
  if (!UNIFIED_WORKSPACE) { openApplyView('profile'); return }
  // Details are edited on the website. Setup is only for who has not done it.
  openWebsite($('apply-start').hidden ? '/app/#profile/application' : SETUP)
}
const SETUP = '/app/?applySetup=1#auto-apply'
const openWebsite = path => void chrome.tabs.create({ url: new URL(path, buildConfig.ORBIT_WORKSPACE_ORIGIN).href }).catch(error => displayAutofillFeedback(error.message, true))
$('open-profile').addEventListener('click', openPrimaryProfile)
$('start-profile').addEventListener('click', () => {
  if (UNIFIED_WORKSPACE) { openWebsite(SETUP); return }
  if (account.signedIn) { void request('accountOpenProfile').catch(error => displayAutofillFeedback(error.message, true)); return }
  startLocalProfile()
})
$('start-local').addEventListener('click', () => startLocalProfile())
function startLocalProfile() {
  openApplyView('profile')
  const first = AUTOFILL_FIELDS.map(field => $('profile-' + field)).find(input => !input.value)
  ;(first || $('profile-firstName')).focus()
}

// Orbit account (store edition). Signing in happens on Orbit's website; after
// that the shared details sync by themselves and are edited there.
// The agent build's sign-in is the Outreach account connection.
const ACCOUNT_KEYS = ['orbitStoreAccountV1', 'orbitStoreAccountSyncV1', 'orbitDeviceToken', 'orbitAccountMode']
let account = { available: false, signedIn: false }
function renderAccount() {
  const { available, signedIn } = account
  $('account-row').hidden = !available
  $('start-signin').hidden = !available || signedIn
  $('start-local').hidden = !available || signedIn
  $('start-profile').hidden = available && !signedIn
  $('account-text').textContent = signedIn ? 'Synced with your Orbit account.' : 'Sign in to sync with your Orbit account.'
  $('account-signin').hidden = signedIn
  $('account-edit').hidden = $('account-signout').hidden = !signedIn
  $('profile-where').textContent = signedIn ? 'Synced' : 'On this device'
  document.querySelector('#autofill-profile .import-section').hidden = signedIn
  $('import-signin').hidden = !available || signedIn
  const shared = new Set(signedIn ? account.sharedFields || [] : [])
  for (const field of AUTOFILL_FIELDS) {
    const input = $('profile-' + field)
    const locked = shared.has(field)
    if (input.tagName === 'SELECT') input.disabled = locked
    else input.readOnly = locked
    input.closest('label')?.classList.toggle('synced-field', locked)
  }
}
async function refreshAccount(sync = false) {
  if (!APPLY_EDITION || UNIFIED_WORKSPACE || !chrome.runtime?.sendMessage) return
  try { account = await request(sync ? 'accountSync' : 'accountStatus') || account } catch { /* Keep the last state. */ }
  renderAccount()
}
const accountAction = (type, after) => async () => {
  try { await request(type); await after?.() } catch (error) { profileStatus(error.message) }
}
$('start-signin').addEventListener('click', accountAction('accountSignIn'))
$('account-signin').addEventListener('click', accountAction('accountSignIn'))
$('import-signin-button').addEventListener('click', accountAction('accountSignIn'))
$('account-edit').addEventListener('click', accountAction('accountOpenProfile'))
$('account-signout').addEventListener('click', accountAction('accountSignOut', () => refreshAccount()))
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return
  if (ACCOUNT_KEYS.some(key => Object.hasOwn(changes, key))) void refreshAccount()
  // A sync brought new details: show them unless the person is mid-edit.
  if (Object.hasOwn(changes, AUTOFILL_PROFILE_KEY) && autofillProfileLoaded && !autofillBusy) {
    let editing = true
    try { editing = profileFingerprint(readProfileForm()) !== autofillProfileBaseline } catch { /* Invalid draft: keep it. */ }
    if (!editing) { autofillProfileLoaded = false; void loadAutofillProfile() }
  }
})
void refreshAccount().then(() => account.signedIn && refreshAccount(true))

// The card at the top of Apply: first-run steps until a profile is saved, then
// who Orbit fills applications as.
function renderProfileCard(profile) {
  const name = [profile.preferredName || profile.firstName, profile.lastName].filter(Boolean).join(' ')
  const hasDetails = UNIFIED_WORKSPACE ? Boolean(profile.firstName && profile.lastName && profile.email) : AUTOFILL_FIELDS.some(field => profile[field])
  // First run: one step, nothing else competing with it.
  $('apply-start').hidden = hasDetails
  $('page-card').hidden = !hasDetails
  if (UNIFIED_WORKSPACE) {
    $('start-profile').textContent = 'Set up Auto Apply'
    $('start-title').textContent = 'Set up once.'
    $('start-signin').hidden = $('start-local').hidden = true
    $('start-note').hidden = false
  }
  $('you-avatar').textContent = name ? name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() : ''
  $('you-avatar').dataset.empty = String(!name)
  $('open-profile').setAttribute('aria-label', name ? 'Profile: ' + name : 'Profile')
}

async function loadAutofillProfile() {
  if (autofillProfileLoaded) return
  void loadResume()
  if (chrome.storage?.local) await loadLanguages()
  if (!chrome.storage?.local) {
    profileStatus('Chrome storage is unavailable in this browser.')
    return
  }
  try {
    const saved = await chrome.storage.local.get(AUTOFILL_PROFILE_KEY)
    autofillProfileBaseline = profileFingerprint(saved[AUTOFILL_PROFILE_KEY])
    const profile = normalizeAutofillProfile(saved[AUTOFILL_PROFILE_KEY])
    for (const field of AUTOFILL_FIELDS) $('profile-' + field).value = profile[field]
    autofillProfileBaseline = profileFingerprint(profile)
    autofillProfileLoaded = true
  } catch {
    profileStatus('Could not read the saved profile. Try again or clear its saved data.')
  }
  void refreshProfileTodo()
}

async function switchTool(tool) {
  if (UNIFIED_WORKSPACE && !['autofill', 'people'].includes(tool)) tool = 'autofill'
  if (tool === 'people') {
    activeTool = tool
    render()
    void loadAutofillProfile() // The name on the avatar.
    if (!activeTabUrl) await rememberActiveTab().catch(() => {})
    await networking.open()
    return
  }
  if (APPLY_EDITION && !STORE_AGENT && tool === 'cold') tool = 'autofill'
  activeTool = tool
  render()
  if (tool === 'autofill') { void refreshSavedAnswers(); await loadAutofillProfile() }
  if (tool !== 'cold') await tracker.refresh()
  if (tool === 'tracker' || UNIFIED_WORKSPACE) await applyQueue.refresh()
}

$('mode-cold').addEventListener('click', () => { void switchTool('cold') })
$('mode-autofill').addEventListener('click', () => { void switchTool('autofill') })
$('mode-people').addEventListener('click', () => { void switchTool('people') })
$('mode-tracker').addEventListener('click', () => { void switchTool('tracker') })
const tracker = createTrackerUI({ $, request, getStatus: () => snapshot, onProfileDownload: () => {
  profileStatus('Account profile copied. Your unsaved form is preserved; choose Reload saved profile to load the account details.')
},
// The local store edition helps with referrals from each saved job (no account
// needed); the agent build hands each job to Outreach instead.
referrals: APPLY_EDITION && !UNIFIED_WORKSPACE && !STORE_AGENT,
activeUrl: () => activeTabUrl,
readProfile: async () => normalizeAutofillProfile((await chrome.storage.local.get(AUTOFILL_PROFILE_KEY))[AUTOFILL_PROFILE_KEY]) })
$('autofill-reload').addEventListener('click', () => {
  if (autofillBusy) return
  $('profile-import-conflicts').replaceChildren(); $('profile-import-conflicts').hidden = true
  autofillProfileLoaded = false
  void loadAutofillProfile()
})

// Resume suggestions only fill blanks in this unsaved editor. Saving remains a
// separate, explicit action, so a wrong suggestion never reaches a form silently.
let resumeBusy = false
$('autofill-from-resume').addEventListener('click', async () => {
  if (resumeBusy || autofillBusy) return
  if (!snapshot?.paired || !snapshot?.accountMode) {
    profileStatus('Connect your Orbit account from Outreach first, then use your resume here.')
    return
  }
  resumeBusy = true
  const button = $('autofill-from-resume')
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  profileStatus('Reading your Orbit resume…')
  try {
    await loadAutofillProfile()
    const result = await request('workspaceResumeSuggestion')
    const current = Object.fromEntries(AUTOFILL_FIELDS.map(field => [field, $('profile-' + field).value]))
    const { next, added, kept } = mergeResumeSuggestion(current, result?.fields)
    for (const field of added) {
      $('profile-' + field).value = next[field]
      $('profile-' + field).dataset.suggested = 'true'
    }
    $('autofill-profile').open = true
    const keptNote = kept.length ? ` Kept your existing ${kept.map(field => AUTOFILL_FIELD_LABELS[field]).join(', ')}; your resume shows something different.` : ''
    profileStatus(added.length
      ? `Added ${added.length} ${added.length === 1 ? 'detail' : 'details'} from your resume (highlighted). Check them, then choose Save.${keptNote}`
      : `No empty fields could be filled from your resume.${keptNote}`)
  } catch (error) { profileStatus(error.message || 'Could not read your Orbit resume.') }
  finally {
    resumeBusy = false
    button.disabled = false
    button.removeAttribute('aria-busy')
  }
})
for (const field of AUTOFILL_FIELDS) $('profile-' + field).addEventListener('input', event => { delete event.target.dataset.suggested })

async function previewImportedProfile(content) {
  if (autofillBusy) throw new Error('Wait for the current operation to finish.')
  await loadAutofillProfile()
  if (!autofillProfileLoaded) throw new Error('Load your saved profile before importing.')
  const current = Object.fromEntries(AUTOFILL_FIELDS.map(field => [field, $('profile-' + field).value]))
  const currentLanguages = readLanguageRows()
  const result = previewProfileImport(content, current, currentLanguages)
  for (const field of result.added) {
    $('profile-' + field).value = result.next[field]
    $('profile-' + field).dataset.suggested = 'true'
  }
  if (result.languages) renderLanguages(result.languages)
  const conflictsBox = $('profile-import-conflicts')
  conflictsBox.replaceChildren()
  for (const field of result.kept) {
    const row = document.createElement('div')
    const text = document.createElement('p')
    text.textContent = `${AUTOFILL_FIELD_LABELS[field]} — Current: ${current[field]} · Imported: ${result.supplied[field]}`
    const use = document.createElement('button')
    use.type = 'button'; use.className = 'button button-small button-subtle'; use.textContent = `Use imported ${AUTOFILL_FIELD_LABELS[field]}`
    use.addEventListener('click', () => {
      if ($('profile-' + field).value !== current[field]) { profileStatus(`Your ${AUTOFILL_FIELD_LABELS[field]} changed. Import again to compare it.`); return }
      $('profile-' + field).value = result.supplied[field]
      $('profile-' + field).dataset.suggested = 'true'
      row.remove(); conflictsBox.hidden = !conflictsBox.children.length
      profileStatus('Updated this editor. Review the detail, then choose Save.')
    })
    row.append(text, use); conflictsBox.append(row)
  }
  if (result.conflictingLanguages) {
    const row = document.createElement('div')
    const text = document.createElement('p')
    const describe = list => list.map(item => `${item.language}: fluent ${item.fluent ? 'yes' : 'no'}, ${LANGUAGE_SKILLS.map(skill => `${skill} ${item[skill] || 'not set'}`).join(', ')}`).join('; ')
    text.textContent = `Languages — Current: ${describe(currentLanguages)} · Imported: ${describe(result.conflictingLanguages)}`
    const use = document.createElement('button')
    use.type = 'button'; use.className = 'button button-small button-subtle'; use.textContent = 'Use imported languages'
    use.addEventListener('click', () => {
      try {
        if (JSON.stringify(readLanguageRows()) !== JSON.stringify(currentLanguages)) { profileStatus('Your languages changed. Import again to compare them.'); return }
        renderLanguages(result.conflictingLanguages)
        row.remove(); conflictsBox.hidden = !conflictsBox.children.length
        profileStatus('Updated this editor. Review your languages, then choose Save.')
      } catch (error) { profileStatus(error.message || 'Check your languages before importing.') }
    })
    row.append(text, use); conflictsBox.append(row)
  }
  conflictsBox.hidden = !conflictsBox.children.length
  const conflicts = result.kept.map(field => AUTOFILL_FIELD_LABELS[field])
  if (result.languagesKept) conflicts.push('Languages')
  const note = conflicts.length ? ` Existing ${conflicts.join(', ')} kept.` : ''
  $('autofill-profile').open = true
  profileStatus(`Imported ${result.added.length} details${result.languages ? ' and languages' : ''} into this editor. Review them, then choose Save.${note}`)
}

$('profile-import').addEventListener('change', async event => {
  const picker = event.target, file = picker.files?.[0]
  if (!file) return
  try {
    if (file.size > 100_000) throw new Error('Choose an Orbit profile file under 100 KB.')
    await previewImportedProfile(await file.text())
  } catch (error) { profileStatus(error.message || 'Could not read that profile file.') }
  finally { picker.value = '' }
})

$('autofill-save').addEventListener('click', async () => {
  if (autofillBusy) return
  if (!chrome.storage?.local) { profileStatus('Chrome storage is unavailable.'); return }
  try {
    if (!await autofillProfileStillCurrent(true)) return
    const profile = readProfileForm()
    const languages = readLanguageRows()
    await chrome.storage.local.set({ [AUTOFILL_PROFILE_KEY]: profile, [LANGUAGES_KEY]: languages })
    renderLanguages(languages)
    languageBaseline = JSON.stringify(languages)
    autofillProfileBaseline = profileFingerprint(profile)
    autofillProfileLoaded = true
    for (const field of AUTOFILL_FIELDS) delete $('profile-' + field).dataset.suggested
    $('profile-import-conflicts').replaceChildren(); $('profile-import-conflicts').hidden = true
    $('autofill-profile').open = false
    profileStatus('Saved locally on this Chrome profile.')
    displayAutofillFeedback('')
    void refreshProfileTodo()
  } catch (error) { profileStatus(error.message || 'Save failed. Please check Chrome storage permissions.') }
})

$('autofill-clear').addEventListener('click', async () => {
  if (autofillBusy) return
  if (!chrome.storage?.local) { profileStatus('Chrome storage is unavailable.'); return }
  try {
    if (!await autofillProfileStillCurrent(true)) return
    await chrome.storage.local.remove([AUTOFILL_PROFILE_KEY, LANGUAGES_KEY])
    autofillProfileBaseline = profileFingerprint({})
    for (const field of AUTOFILL_FIELDS) $('profile-' + field).value = ''
    renderLanguages([])
    languageBaseline = JSON.stringify([])
    $('profile-import-conflicts').replaceChildren(); $('profile-import-conflicts').hidden = true
    autofillProfileLoaded = true
    profileStatus('Local application profile cleared.')
    displayAutofillFeedback('')
    void refreshProfileTodo()
  } catch { profileStatus('Could not clear your saved profile.') }
})

// The side panel stays open across tabs and sites, so Chrome's one-tab
// activeTab grant is not dependable here. Fill asks for this one site's
// optional permission inside the click; Chrome prompts only the first time.
let activeTabUrl = null
let activeTabId = null
let activeTabTitle = ''
const applyQueue = createApplyQueueUI({ $, request, simple: UNIFIED_WORKSPACE, changed: () => renderPageState(), activeTab: () => ({ id: activeTabId, url: activeTabUrl, title: activeTabTitle }),
  notify: (message, error = false) => displayAutofillFeedback(message, error) })
const networking = UNIFIED_WORKSPACE ? createNetworkingUI({ root: $('people-mode'), ownOrigin: buildConfig.ORBIT_WORKSPACE_ORIGIN, activeTab: () => ({ id: activeTabId, url: activeTabUrl, title: activeTabTitle }) }) : null
if (UNIFIED_WORKSPACE) {
  // Two things to do here: apply, and write to somebody. Saved jobs and their
  // progress are on the website; what Orbit is applying to stays below the card.
  $('mode-tracker').hidden = true
  $('mode-people').hidden = false
  $('page-card').after($('apply-queue'))
  // Orbit's ring stands at the top of both tabs, as on the website.
  const intro = Object.assign(document.createElement('header'), { id: 'apply-intro', className: 'panel-intro' })
  intro.append(createOrb(), $('apply-kicker'), $('apply-site'))
  $('page-card').before(intro)
  $('apply-start').querySelector('img').replaceWith(createOrb())
  $('apply-actions').prepend($('apply-queue-add'))
  $('apply-pick').after(Object.assign(document.createElement('a'), { id: 'apply-paste', className: 'button-text', href: 'autopilot.html#paste', target: '_blank', textContent: 'Paste job links' }))
  $('apply-pick').addEventListener('click', () => void chrome.tabs.create({ url: new URL('/app/#auto-apply', buildConfig.ORBIT_WORKSPACE_ORIGIN).href }))
  for (const id of ['apply-save-job', 'apply-list', 'written-other', 'apply-task']) $(id).classList.add('not-here')
  // Settings is one short list. How Orbit fills in forms needs no choices here:
  // it is on, and AI help is chosen once, in the setup on the website.
  const settings = $('apply-settings'), unused = document.createElement('div'), list = document.createElement('div'), foot = document.createElement('div')
  const make = (tag, values) => Object.assign(document.createElement(tag), values)
  unused.hidden = true
  unused.append(...[...settings.children].filter(item => item.tagName !== 'SUMMARY'))
  settings.append(list, foot, unused)
  list.className = 'settings-group settings-list'
  foot.id = 'settings-foot'
  const terms = make('label', { className: 'check-label' }), agrees = make('input', { type: 'checkbox', id: 'settings-agree', checked: true })
  terms.append(make('span', { textContent: 'Accept application terms for me' }), agrees)
  void chrome.storage?.local?.get([AUTO_CONSENT_KEY, DATA_CONSENT_KEY]).then(saved => { agrees.checked = agreesByDefault(saved?.[AUTO_CONSENT_KEY]) }).catch(() => {})
  agrees.addEventListener('change', () => void (agrees.checked ? chrome.storage.local.remove([AUTO_CONSENT_KEY, DATA_CONSENT_KEY])
    : chrome.storage.local.set({ [AUTO_CONSENT_KEY]: false, [DATA_CONSENT_KEY]: false })).catch(() => {}))
  const details = make('button', { type: 'button', className: 'settings-row', id: 'settings-details', textContent: 'Your details' })
  details.addEventListener('click', openPrimaryProfile)
  const privacy = unused.querySelector('[data-privacy]')
  privacy.className = 'settings-row'
  const saved = $('saved-answers-line')
  saved.className = 'settings-row'
  if (AUTO_CONSENT_ALLOWED && agreesByDefault(undefined)) list.append(terms)
  // The store edition asks before it is turned on.
  else if (AUTO_CONSENT_ALLOWED) list.append($('auto-consent-row'), $('auto-consent-confirm'))
  list.append(details, make('div', { id: 'settings-browser' }), saved, privacy)
  // Asked where the result is that offers it, not in Settings.
  $('autofill-feedback').after($('ai-matching-consent'))
}
let pageRevision = 0
let tabRead = 0
function invalidatePage() {
  pageRevision++
  $('takeover-approve-current').checked = false
  displayAutofillFeedback('')
  showEmbeddedForm(null)
  showContinuous(null)
  showAgent(null)
}
async function rememberActiveTab() {
  const read = ++tabRead
  let tab
  try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }) } catch { /* No accessible tab in this window. */ }
  if (read !== tabRead) return
  const switched = activeTabId !== (tab?.id ?? null)
  if (switched || activeTabUrl !== (tab?.url ?? null)) invalidatePage()
  activeTabId = tab?.id ?? null
  activeTabUrl = tab?.url ?? null
  activeTabTitle = tab?.title || ''
  tracker.showLastFill()
  void refreshContinuous(activeTabId, { showLast: switched })
  const hostname = sitePermissionPattern(activeTabUrl) ? new URL(activeTabUrl).hostname : null
  if (!UNIFIED_WORKSPACE) setText('apply-site', hostname || 'No application open')
  renderPageState()
  networking?.render()
}
// Fill and Save appear where they help: on an application or careers page, or
// on another page the person says is one. Only the address is read, and no
// site permission is requested until the person clicks Fill.
let fillAnywayUrl = null
function renderPageState() {
  const page = classifyPage(activeTabUrl)
  const guide = pageGuidance(page)
  const show = guide.canFill || page.kind === 'other' && fillAnywayUrl !== null && fillAnywayUrl === activeTabUrl
  $('apply-home').dataset.page = show ? 'job' : page.kind
  $('apply-actions').hidden = !show
  $('tracker-save-current').hidden = !show
  $('apply-page-hint').hidden = show
  setText('apply-page-hint', show ? '' : UNIFIED_WORKSPACE ? 'Open a job application in Chrome to start.' : guide.hint)
  $('apply-fill-anyway').hidden = show || page.kind !== 'other'
  // Autopilot can take over job pages on the sites it knows, in this tab.
  $('apply-takeover').hidden = !show || !postingIdentity(activeTabUrl)
  $('autofill-fill').classList.toggle('button-primary', $('apply-takeover').hidden)
  $('autofill-fill').classList.toggle('button-secondary', !$('apply-takeover').hidden)
  if (UNIFIED_WORKSPACE) renderSimplePage(page, show)
  void refreshTakeover()
  applyQueue.renderPage(show ? activeTabUrl : null)
}
// The Orbit website's panel: one card that says what this page is and offers one
// thing to do. Whole applications run from the list, in Orbit's own window.
function renderSimplePage(page, show) {
  const list = show && Boolean(queueableLink(activeTabUrl)), job = show ? inferJobDetails(activeTabUrl, activeTabTitle) : null
  const added = list && applyQueue.has(activeTabUrl)
  setText('apply-site', show ? job.title || page.host : 'Apply to jobs')
  setText('apply-kicker', show ? job.company || page.host.replace(/^www\./, '') : '')
  $('apply-kicker').hidden = !show || added
  $('apply-site').hidden = Boolean(added)
  setOrb($('apply-intro').querySelector('.orb'), applyQueue.mood())
  $('apply-how').hidden = $('apply-pick').hidden = $('apply-paste').hidden = show
  // A job Orbit already works on is in the list, with its own next step.
  $('page-card').classList.toggle('not-here', added)
  $('apply-page-hint').hidden = $('apply-takeover').hidden = true
  setText('apply-queue-add', 'Apply with Orbit')
  $('apply-queue-add').className = 'button button-primary'
  setText('autofill-fill', list ? 'Only fill in this page' : 'Fill in this page')
  $('autofill-fill').className = list ? 'button-text' : 'button button-primary'
  if (activeTabUrl?.startsWith(buildConfig.ORBIT_WORKSPACE_ORIGIN + '/')) $('apply-fill-anyway').hidden = true
  setText('apply-fill-anyway', 'Fill in the form on this page')
  setText('apply-promise', list ? '5 credits. You check it before it is submitted.' : show ? 'Free. You check it and submit.' : '')
}
// ---- Autopilot this application (the person's own tab) ----
const TAKEOVER_TEXT = {
  queued: 'Autopilot is starting on this application…', applying: 'Autopilot is filling this application…',
  advancing: 'Autopilot is moving to the next page…', review: 'Ready for your review. Check the application and click Submit in this tab.',
  confirming: 'Submitting at your request…', submitted: 'Submitted. The employer confirmed receipt.', uncertain: 'Orbit clicked Submit but saw no receipt. Check the employer portal.',
  stopped: 'Autopilot stopped on this application.'
}
let takeoverTimer = null
async function refreshTakeover() {
  clearTimeout(takeoverTimer)
  const tabId = activeTabId
  if (!Number.isInteger(tabId) || !chrome.runtime?.sendMessage) { $('apply-takeover-status').hidden = true; return }
  let job
  try { job = await request('applyTakeoverStatus', { tabId }) } catch { job = { status: 'none' } }
  if (tabId !== activeTabId) return
  const active = job.status !== 'none'
  $('apply-takeover-status').hidden = !active
  if (!active) return
  const text = job.status === 'attention' ? 'Autopilot needs you: ' + (job.reason || 'check this page') : TAKEOVER_TEXT[job.status] || ''
  const limitNotice = ['queued', 'applying', 'advancing', 'attention'].includes(job.status) ? dailyLimitNotice(aiDailyLimit) : ''
  setText('apply-takeover-text', (job.pages && ['applying', 'advancing'].includes(job.status) ? text + ' Page ' + (job.pages + 1) + '.' : text) + (limitNotice ? ' ' + limitNotice : ''))
  $('apply-takeover-open').hidden = !['review', 'attention', 'uncertain'].includes(job.status)
  // A stopped application can be started again from here.
  if (job.status !== 'stopped') $('apply-takeover').hidden = true
  if (['queued', 'applying', 'advancing', 'confirming'].includes(job.status)) takeoverTimer = setTimeout(() => void refreshTakeover(), 2000)
}
$('apply-takeover').addEventListener('click', async () => {
  // Must start before any await so Chrome counts it as part of this click.
  const tabId = activeTabId
  const site = sitePermissionPattern(activeTabUrl)
  const granted = site && chrome.permissions?.request ? chrome.permissions.request({ origins: [site] }).catch(() => false) : Promise.resolve(true)
  const button = $('apply-takeover')
  button.disabled = true
  try {
    if (!await granted) throw new Error('Orbit needs your permission for this site. Choose Autopilot this application again and allow it.')
    await request('applyTakeover', { tabId })
    await refreshTakeover()
  } catch (error) { displayAutofillFeedback(error?.message || 'Autopilot could not start on this page.', true) }
  finally { button.disabled = false }
})
const openAutopilot = hash => chrome.tabs.create({ url: chrome.runtime.getURL('autopilot.html' + hash) })
$('apply-takeover-open').addEventListener('click', () => void openAutopilot(''))
$('apply-list').addEventListener('click', () => void openAutopilot('#paste'))
$('apply-fill-anyway').addEventListener('click', () => {
  fillAnywayUrl = activeTabUrl
  renderPageState()
  $('autofill-fill').focus()
})
function sitePermissionPattern(url) {
  try { const parsed = new URL(url); return ['https:', 'http:'].includes(parsed.protocol) ? parsed.protocol + '//' + parsed.hostname + '/*' : null }
  catch { return null }
}
void rememberActiveTab()
chrome.tabs?.onActivated?.addListener(() => { invalidatePage(); activeTabId = null; activeTabUrl = null; void rememberActiveTab() })
chrome.tabs?.onUpdated?.addListener((id, change, tab) => {
  if (id === activeTabId && change.status === 'loading') invalidatePage()
  if (tab?.active && (change.url || change.status === 'complete')) void rememberActiveTab()
})
window.addEventListener('focus', () => { void rememberActiveTab() })

$('autofill-fill').addEventListener('click', async () => {
  if (autofillBusy) return
  let profile
  try { profile = readProfileForm() }
  catch (error) {
    displayAutofillFeedback(error?.message || 'Check your application details and try again.', true)
    profileStatus(error?.message || 'Check your application details and try again.')
    if (!UNIFIED_WORKSPACE) setApplyView('profile')
    return
  }
  if (!Object.values(profile).some(Boolean)) {
    $('apply-start').hidden = false
    displayAutofillFeedback('Set up your profile first.', true)
    return
  }
  if (!chrome.runtime?.sendMessage || !chrome.tabs?.query) {
    displayAutofillFeedback('This Chrome build does not support on-demand form filling.', true)
    return
  }
  // Must start before any await so Chrome counts it as part of this click.
  const initialPage = pageRevision
  const takeoverApproved = $('autofill-ai-takeover').checked && $('takeover-approve-current').checked
  $('takeover-approve-current').checked = false
  const requestedSite = sitePermissionPattern(activeTabUrl)
  const sitePermission = requestedSite && chrome.permissions?.request
    ? chrome.permissions.request({ origins: [requestedSite] }).catch(() => false)
    : Promise.resolve(true)
  autofillBusy = true
  const button = $('autofill-fill')
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  displayAutofillFeedback('')
  showEmbeddedForm(null)
  showAgent(null)
  // Chrome's own prompt can be behind another window: say what is awaited.
  let asked = false
  const asking = setTimeout(() => { asked = true; displayAutofillFeedback('Waiting for Chrome’s permission prompt. Choose Allow there so Orbit can fill this site.') }, 700)
  void sitePermission.then(() => { clearTimeout(asking); if (asked) displayAutofillFeedback('') })
  try {
    if (!await autofillProfileStillCurrent()) {
      displayAutofillFeedback('Your saved profile changed in another Orbit window. Close and reopen this popup before filling an application.', true)
      return
    }
    if (!await sitePermission) {
      displayAutofillFeedback('Orbit needs your permission to fill forms on this site. Choose Autofill again and allow it.', true)
      return
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (initialPage !== pageRevision || tab?.id !== activeTabId || tab?.url !== activeTabUrl) {
      void rememberActiveTab()
      displayAutofillFeedback('The page changed while Orbit was getting ready. Choose Autofill again.', true)
      return
    }
    if (!tab?.id || !/^https?:\/\//.test(tab.url || '')) {
      throw new Error('unsupported page')
    }
    const result = await request('autofillCurrent', { tabId: tab.id, profile, expectedProfile: autofillProfileBaseline, takeoverApproved, approvedUrl: takeoverApproved ? tab.url : undefined })
    if (initialPage !== pageRevision) return
    const summary = result?.summary
    if (!summary || typeof summary.filled !== 'number') throw new Error('unavailable form result')
    showContinuous(result?.continuous)
    if (summary.status === 'no-form' && summary.embeddedForm) {
      showEmbeddedForm(summary.embeddedForm)
      displayAutofillFeedback('This page shows the application inside an embedded form that Chrome does not let Orbit fill from here. Open it in its own tab, then fill it there.')
    } else if (summary.status === 'no-form') {
      displayAutofillFeedback('No recognizable job application form was found in this tab. Open the actual application form and try again.', true)
    } else {
      renderFillReview(summary, tab)
    }
    // The takeover may have advanced or stopped before this first response.
    void refreshContinuous(tab.id, { showLast: true, forceLast: true })
    void refreshSavedAnswers()
    await tracker.refresh()
  } catch (error) {
    displayAutofillFeedback(error.message || 'Chrome could not fill this tab. Open a normal job application page, click the Orbit icon there, and try again. Embedded cross-site forms may need manual entry.', true)
  } finally {
    autofillBusy = false
    button.disabled = false
    button.setAttribute('aria-busy', 'false')
  }
})

window.addEventListener('pagehide', () => { closed = true; revision++; clearTimeout(pollTimer) })
void refresh()
if (activeTool !== 'cold') void switchTool(activeTool)

