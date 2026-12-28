// Hand-off from a saved job to a Cold Email task. Pure helpers so the worker,
// panel and tests share one definition of the URL and of "linked run".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Workspace Cold Email URL. Carries only the opaque account job ID, never job text or profile values. */
export function outreachWorkspaceUrl(connectPage, extensionId, accountApplicationId = null, seed = null) {
  const url = new URL(connectPage)
  url.search = ''
  url.searchParams.set('extensionId', extensionId)
  if (accountApplicationId != null) {
    if (!UUID.test(accountApplicationId)) throw new Error('Invalid account application identifier.')
    url.searchParams.set('applicationId', accountApplicationId)
  } else if (seed != null) {
    // A one-time code only; the workspace exchanges it with the extension.
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(seed)) throw new Error('Invalid hand-off code.')
    url.searchParams.set('seed', seed)
  }
  url.hash = 'outreach'
  return url.href
}

/** True when the account's latest run was started for this local job. */
export function runBelongsTo(run, record, links = {}) {
  const id = run?.applicationId
  if (typeof id !== 'string' || !id) return false
  return id === record.id || (Array.isArray(links[record.id]) && links[record.id].includes(id))
}

const RUN_LABELS = {
  queued: 'Queued', running: 'Working', paused_user: 'Paused', paused_browser: 'Needs your browser',
  completed: 'Finished', failed: 'Stopped with an issue', cancelled: 'Stopped'
}

/** One line for the job card. Draft counts are server-confirmed; nothing implies a sent email. */
export function linkedRunSummary(run) {
  const state = RUN_LABELS[run?.status] || 'In progress'
  const requested = Number.isSafeInteger(run?.draftsRequested) && run.draftsRequested > 0 ? run.draftsRequested : null
  const confirmed = Number.isSafeInteger(run?.draftsConfirmed) && run.draftsConfirmed >= 0 ? Math.min(run.draftsConfirmed, requested ?? run.draftsConfirmed) : null
  const drafts = requested ? ` · ${confirmed ?? 0} of ${requested} drafts confirmed` : confirmed ? ` · ${confirmed} ${confirmed === 1 ? 'draft' : 'drafts'} confirmed` : ''
  return 'Cold Email: ' + state + drafts
}
