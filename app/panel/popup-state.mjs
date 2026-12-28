// Presentation only. Execution and authorization remain in the worker.
const stageNames = Object.freeze({
  relay: 'Connecting to your browser', linkedin_search: 'Finding people on LinkedIn',
  profile_read: 'Reading LinkedIn profiles', gmail_open: 'Opening your authorized Gmail',
  account_verification: 'Checking your Gmail account', compose: 'Preparing your email drafts',
  draft_save: 'Saving to Gmail Drafts', draft_confirmation: 'Confirming saved drafts'
})
const issues = Object.freeze({
  BROWSER_DISCONNECTED: 'Reconnect your authorized Chrome tabs to continue.',
  GMAIL_TAB_NOT_AUTHORIZED: 'Connect a Gmail tab to continue.',
  GMAIL_ACCOUNT_MISMATCH: 'Check that your authorized Gmail tab uses the right account.',
  LINKEDIN_ATTENTION: 'Complete the login or verification in your LinkedIn tab.',
  GMAIL_DRAFT_UNCONFIRMED: 'A draft could not be confirmed. Review it in your workspace before trying again.',
  TASK_FAILED: 'Open your workspace to review this task and its next step.'
})
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null

export function popupView(snapshot, { loading = false, stale = false } = {}) {
  const s = snapshot || {}
  const paired = s.paired === true
  const known = typeof s.paired === 'boolean' && ['Connected', 'Reconnecting', 'Stopped'].includes(s.status)
  const unverified = paired && s.status === 'Connected' && s.accountStateVerified === false
  const unavailable = stale || (!loading && !known) || unverified
  const connected = paired && s.status === 'Connected' && !unavailable
  const tabs = Array.isArray(s.tabs) ? s.tabs : []
  const blocked = tabs.some(tab => tab.blocked)
  const suspended = tabs.some(tab => tab.suspended)
  const localDiagnostics = s.accountMode === false && s.developerMode === true
  const connection = loading ? ['Checking connection', 'Getting the latest status from Orbit.', 'neutral']
    : unavailable ? ['Connection unavailable', 'Open your workspace or retry the connection check.', 'warning']
      : !paired ? ['Not connected', 'Sign in to link this Chrome installation.', 'neutral']
        : connected ? [localDiagnostics ? 'Local diagnostics' : 'Connected', localDiagnostics ? 'Connected to the local test relay.' : 'Linked to your Orbit account.', 'success']
          : ['Reconnecting', 'Restoring your authorized browser connection.', 'warning']
  const sites = Object.fromEntries(['linkedin', 'gmail'].map(site => {
    const local = tabs.filter(tab => tab.site === site)
    const needsAttention = local.some(tab => tab.blocked)
    const suspended = local.some(tab => tab.suspended)
    const ready = connected && !needsAttention && !suspended && (count(s.authorizedTabs?.[site]) || 0) > 0
    const label = needsAttention ? 'Needs verification' : unavailable || loading ? 'Status unavailable'
      : paired && !connected || suspended ? 'Reconnecting' : ready ? 'Ready' : 'Not authorized'
    return [site, { ready, label, tone: needsAttention ? 'warning' : ready ? 'success' : 'neutral', canAuthorize: connected && s.accountMode !== false && !ready && !needsAttention && !suspended }]
  }))
  const run = s.run
  const confirmed = count(run?.draftsConfirmed)
  const requestedCount = count(run?.draftsRequested)
  const requested = requestedCount > 0 ? requestedCount : null
  const progress = run && requested ? {
    value: confirmed === null ? null : Math.min(100, 100 * confirmed / requested),
    label: confirmed === null ? 'Waiting for confirmed drafts'
      : confirmed > requested ? `${confirmed} drafts confirmed · target ${requested}` : `${confirmed} of ${requested} drafts confirmed`,
    confirmed, requested
  } : null
  let task = { title: 'Ready when you are.', detail: 'Create a networking task in your Orbit workspace.', label: 'Ready', tone: 'neutral', active: false }
  if (run) {
    const detail = issues[run.errorCode]
    switch (run.status) {
      case 'queued': case 'requested':
        task = { title: 'Your task is lined up.', detail: 'Open your workspace to follow its progress.', label: run.status === 'queued' ? 'Queued' : 'Starting', tone: 'neutral' }; break
      case 'running':
        task = { title: ['linkedin_search', 'profile_read'].includes(run.stage) ? 'Finding your people.' : 'Orbit is on it.', detail: detail || stageNames[run.stage] || 'Your task is running. Open your workspace for details.', label: 'Working', tone: 'brand', active: !detail }; break
      case 'completed': {
        const allConfirmed = requested && confirmed === requested && !run.errorCode
        task = { title: allConfirmed ? 'Drafts ready to review.' : 'Run finished.',
          detail: detail || (allConfirmed ? 'Your confirmed drafts are saved in Gmail.'
            : confirmed === 0 ? 'No drafts have been confirmed. Open your workspace to review the result.'
              : confirmed === null ? 'Open your workspace to review the results. Draft counts are unavailable.'
                : `${confirmed} ${confirmed === 1 ? 'draft' : 'drafts'} confirmed. Open your workspace to review the results.`),
          label: allConfirmed ? 'Completed' : 'Review results', tone: allConfirmed ? 'success' : 'warning' }; break
      }
      case 'paused_browser': case 'paused_attention': case 'paused_user': case 'paused':
        task = { title: 'Your run is paused.', detail: detail || (run.status === 'paused_browser' ? 'Reconnect your browser, then continue in your workspace.' : 'Open your workspace to review and continue this task.'), label: run.status === 'paused_attention' ? 'Needs attention' : 'Paused', tone: 'warning' }; break
      case 'failed':
        task = { title: 'Your task needs attention.', detail: detail || 'Open your workspace to review what happened and choose the next step.', label: 'Needs review', tone: 'warning' }; break
      case 'stopped':
        task = { title: 'Run stopped.', detail: 'Open your workspace to review any saved progress.', label: 'Stopped', tone: 'neutral' }; break
      default:
        task = { title: 'Check your workspace.', detail: 'The task status is unavailable here. Open your workspace for its latest update.', label: 'Status unavailable', tone: 'neutral' }
    }
  } else if (connected && (!sites.linkedin.ready || !sites.gmail.ready)) {
    task = { title: 'Connect your tabs.', detail: 'Choose the LinkedIn and Gmail tabs Orbit can use.', label: 'Set up', tone: 'neutral' }
  } else if (connected && s.browserReady !== true) {
    task = { title: 'Checking your workspace.', detail: 'Your tabs are connected. Open your workspace to check task availability.', label: 'Checking', tone: 'neutral' }
  }
  if (loading || unavailable) task = { title: loading ? 'Checking in with Orbit.' : 'Let’s reconnect.', detail: loading ? 'Your latest task will appear here.' : 'Task status is unavailable. Retry or open your workspace.', label: loading ? 'Checking' : 'Status unavailable', tone: 'neutral' }
  else if (paired && !connected) task = { title: 'Waiting for your browser.', detail: 'Open your workspace if the connection does not return.', label: 'Reconnecting', tone: 'warning' }
  else if (blocked) task = { title: 'LinkedIn needs you.', detail: 'Finish the verification step to continue.', label: 'Needs attention', tone: 'warning' }
  else if (suspended) task = { title: 'Browser access paused.', detail: 'Orbit is reconnecting your authorized tabs. Open your workspace if this continues.', label: 'Paused', tone: 'warning' }
  return { paired, connected, unavailable, connection, sites, task, showConnect: !paired && !loading && !unavailable,
    showStop: paired || loading || unavailable, showAttention: blocked && connected,
    progress: connected ? progress : null, active: connected && !blocked && task.active === true }
}

// Arbitrary transport errors can contain URLs or credentials: display mapped copy only.
export function friendlyError(error) {
  const message = typeof error === 'string' ? error : error?.message || ''
  if (/stopped locally/i.test(message)) return 'Browser control has stopped. Orbit is still confirming the disconnect with your account.'
  if (/worker is still stopping/i.test(message)) return 'The previous browser action is stopping. Wait briefly, refresh the task, then choose Resume again.'
  if (/task changed/i.test(message)) return 'This task changed in another Orbit window. Refresh its status before trying again.'
  if (/authorize the LinkedIn and Gmail tabs/i.test(message)) return 'Reconnect Chrome and authorize both LinkedIn and Gmail before resuming.'
  if (/uncertain mail action/i.test(message)) return 'Review the earlier mail action in Gmail before starting another run. Orbit will not replay it automatically.'
  if (/verification|checkpoint|authwall/i.test(message)) return 'Finish LinkedIn verification in its tab, then try Continue again.'
  if (/choose.*tab|only.*LinkedIn.*Gmail|not allowed|unsupported.*tab/i.test(message)) return 'Choose the LinkedIn or Gmail tab you want Orbit to use, then try again.'
  if (/pairing.*(invalid|expired)|invalid.*code/i.test(message)) return 'That pairing code is invalid or expired. Request a new code.'
  if (/internal pairing requires/i.test(message)) return 'Enter the internal Relay address and pairing code.'
  if (/expired|revoked|sign in|connect.*first/i.test(message)) return 'Reconnect your account from the Orbit workspace.'
  if (/timeout|timed out|unavailable|network|fetch|connection|receiving end|reconnect/i.test(message)) return 'Orbit could not confirm that action. Try it again or open your workspace.'
  return 'Orbit could not complete that action. Try again or open your workspace for help.'
}
