import { APPLICATION_HISTORY_KEY, APPLICATION_STATUSES, APPLICATION_STATUS_LABELS } from './application-history.mjs'
import { runBelongsTo, linkedRunSummary } from './application-outreach.mjs'
import { AUTOPILOT_KEY } from './application-autopilot.mjs'
import { canonicalPostingKey } from './autopilot-postings.mjs'
import { postingIdentity } from './application-scope.mjs'
import { REFERRAL_NOTE_LIMIT, peopleSearchUrl, referralNote } from './referral-note.mjs'

const receiptLabels = new Map([
  ['submitted', 'Submitted by Autopilot · employer confirmed receipt'],
  ['confirming', 'Autopilot is waiting for the employer’s submission receipt.'],
  ['uncertain', 'Autopilot could not confirm submission. Check the employer portal.']
])

function receipts(queue) {
  const byPosting = new Map()
  for (const job of queue?.jobs || []) {
    if (!job.claimedAt || !receiptLabels.has(job.status)) continue
    const key = canonicalPostingKey(job.scope)
    if (key && byPosting.get(key) !== 'submitted') byPosting.set(key, job.status)
  }
  return byPosting
}

// referrals: the store edition's referral help (LinkedIn search and a note to
// copy) in place of the account-linked Cold Email handoff.
export function createTrackerUI({ $, request, onProfileDownload, getStatus = () => null, referrals = false, readProfile = async () => ({}), activeUrl = () => '' }) {
  let busy = false, syncBusy = false, preview = null, outreachBusy = false
  let links = {}, lastRun = null, refreshNumber = 0
  let lastFill = null
  // What a finished fill means depends on the step it was for.
  const completedLabels = {
    last: 'Last fill saved to Tracker. Review the application and submit it yourself.',
    resume: 'This is the resume step, and the application has only started. Check that your resume is attached, then go on to the next step. Nothing was submitted.',
    account: 'Your contact details are filled. Choose a password and create the account yourself, then go on with the application.',
    page: 'This page is saved to Tracker. The application is not finished: check the page, then go on to its next step. Nothing was submitted.'
  }
  // The last fill is news only on the site it was for: on another employer's
  // page it would read as if that page had been filled.
  function showLastFill() {
    if (!lastFill) return
    let elsewhere = false
    try { elsewhere = Boolean(lastFill.url && activeUrl()) && new URL(lastFill.url).hostname !== new URL(activeUrl()).hostname } catch {}
    $('apply-task').textContent = elsewhere ? '' : lastFill.text
  }
  const accountConnected = () => { const state = getStatus(); return Boolean(state?.paired && state?.accountMode) }
  const status = text => { $('tracker-status').textContent = text }
  const make = (tag, text, className) => {
    const element = document.createElement(tag)
    if (text) element.textContent = text
    if (className) element.className = className
    return element
  }
  async function action(fn) {
    if (busy) return
    busy = true
    $('tracker-save-current').disabled = $('apply-save-job').disabled = true
    try { await fn(); await refresh() } catch (error) {
      const message = error.message || 'Could not update the local tracker.'
      status(message); $('apply-task').textContent = message
    }
    finally { busy = false; $('tracker-save-current').disabled = $('apply-save-job').disabled = false }
  }
  function renderRecords(records, byPosting) {
    const list = $('tracker-list')
    list.replaceChildren()
    if (!records.length) { list.append(make('p', 'No saved jobs yet. Open a job page and choose Save current job.', 'tracker-empty')); return }
    for (const record of records) {
      const card = make('article', '', 'tracker-card')
      const title = make('a', record.title, 'tracker-title')
      title.href = record.url; title.target = '_blank'; title.rel = 'noopener noreferrer'
      card.append(title)
      card.append(make('p', [record.company, new URL(record.url).hostname].filter(Boolean).join(' · '), 'tracker-meta'))
      const receipt = byPosting.get(canonicalPostingKey(postingIdentity(record.url)))
      const receiptLabel = receiptLabels.get(receipt)
      card.append(make('p', receiptLabel || APPLICATION_STATUS_LABELS[record.status], 'tracker-state'))
      if (receiptLabel && record.status === 'user_confirmed_submitted') card.append(make('p', APPLICATION_STATUS_LABELS[record.status], 'tracker-meta'))
      if (record.filledCount) card.append(make('p', record.filledCount + ' fields filled · ' +
        (record.remainingCount == null ? 'remaining questions not counted' : record.remainingCount + ' visible required fields still empty') +
        (receiptLabel ? '.' : '. Review dropdowns, attachments and every answer.'), 'tracker-meta'))
      const controls = make('div', '', 'tracker-controls')
      const select = make('select')
      select.setAttribute('aria-label', 'Status for ' + record.title)
      for (const value of APPLICATION_STATUSES) {
        const option = make('option', APPLICATION_STATUS_LABELS[value]); option.value = value; select.append(option)
      }
      select.value = record.status
      const confirmation = make('label', '', 'check-label')
      const check = make('input'); check.type = 'checkbox'
      confirmation.append(check, document.createTextNode('I submitted this application on the employer’s website.'))
      confirmation.hidden = true
      select.addEventListener('change', () => { check.checked = false; confirmation.hidden = select.value !== 'user_confirmed_submitted' })
      const save = make('button', 'Update status', 'button button-small'); save.type = 'button'
      save.addEventListener('click', () => {
        if (select.value === 'user_confirmed_submitted' && !check.checked) { confirmation.hidden = false; status('Confirm your own submission before marking this application submitted.'); return }
        void action(async () => {
          await request('applicationUpdate', { id: record.id, status: select.value, expectedRevision: record.revision, confirmed: check.checked })
          status('Application status saved locally.')
        })
      })
      const remove = make('button', 'Remove local record', 'button button-small button-subtle'); remove.type = 'button'
      remove.addEventListener('click', () => { void action(async () => {
        await request('applicationRemove', { id: record.id, expectedRevision: record.revision })
        status('Local record removed. Any account copy remains unchanged.')
      }) })
      controls.append(select, save)
      if (receiptLabel) {
        const manual = make('details')
        manual.append(make('summary', 'Manual tracking status'), controls, confirmation)
        card.append(manual)
      } else card.append(controls, confirmation)
      card.append(remove, referrals ? referralSection(record) : outreachSection(record)); list.append(card)
    }
    updateRun(lastRun)
  }
  // Saved job -> people who might refer the person. Orbit opens a LinkedIn
  // search in a new tab and drafts a note to copy. It never reads LinkedIn,
  // contacts anyone or sends the note itself.
  function referralSection(record) {
    const section = make('div', '', 'tracker-referral')
    const name = () => company.value.trim()
    const open = make('button', 'Ask for a referral', 'button button-small tracker-referral-open'); open.type = 'button'
    open.setAttribute('aria-expanded', 'false')
    const panel = make('div', '', 'tracker-referral-panel'); panel.hidden = true
    const label = make('label', 'Company', 'tracker-field')
    const company = make('input'); company.maxLength = 200; company.autocomplete = 'off'; company.value = record.company || ''
    company.placeholder = 'Employer name'
    label.append(company)
    const searches = make('div', '', 'tracker-controls tracker-referral-actions')
    const link = (className) => {
      const anchor = make('a', '', 'button button-small ' + className)
      anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'
      return anchor
    }
    const people = link('tracker-referral-people'), alumni = link('button-subtle tracker-referral-alumni')
    searches.append(people, alumni)
    const write = make('button', 'Write a referral note', 'button button-small button-subtle tracker-referral-write'); write.type = 'button'
    write.setAttribute('aria-expanded', 'false')
    const notePanel = make('div', '', 'tracker-referral-note'); notePanel.hidden = true
    const noteLabel = make('label', 'Note to copy into LinkedIn', 'tracker-field')
    const note = make('textarea'); note.rows = 5; note.maxLength = REFERRAL_NOTE_LIMIT
    noteLabel.append(note)
    const count = make('p', '', 'tracker-meta tracker-referral-count')
    const copy = make('button', 'Copy note', 'button button-small button-primary'); copy.type = 'button'
    const feedback = make('p', '', 'tracker-meta'); feedback.setAttribute('role', 'status')
    notePanel.append(noteLabel, count, copy, feedback)
    const hint = make('p', 'LinkedIn opens in a new tab. Orbit doesn’t read LinkedIn, contact anyone or send this note for you.', 'tracker-meta')
    panel.append(label, searches, write, notePanel, hint)
    let profile = {}
    const showCount = () => { count.textContent = note.value.length + ' / ' + REFERRAL_NOTE_LIMIT + ' characters (LinkedIn’s limit for a connection note)' }
    const update = () => {
      const peopleUrl = peopleSearchUrl(name())
      people.hidden = !peopleUrl
      if (peopleUrl) { people.href = peopleUrl; people.textContent = 'Find people at ' + name() + ' ↗' }
      const school = String(profile.school || '').trim()
      const alumniUrl = school ? peopleSearchUrl(name(), school) : null
      alumni.hidden = !alumniUrl
      if (alumniUrl) { alumni.href = alumniUrl; alumni.textContent = school + ' alumni there ↗' }
    }
    open.addEventListener('click', async () => {
      panel.hidden = !panel.hidden
      open.setAttribute('aria-expanded', String(!panel.hidden))
      if (panel.hidden) return
      profile = await readProfile().catch(() => ({})) || {}
      update()
      if (!name()) company.focus()
    })
    company.addEventListener('input', update)
    // A corrected company name is kept with the saved job (on this device).
    company.addEventListener('change', () => {
      const value = name()
      if (!value || value === record.company) return
      request('applicationDetails', { id: record.id, company: value, expectedRevision: record.revision })
        .then(result => { record.company = value; record.revision = result?.application?.revision ?? record.revision })
        .catch(error => { feedback.textContent = error.message || 'Could not save the company name.' })
    })
    write.addEventListener('click', () => {
      notePanel.hidden = !notePanel.hidden
      write.setAttribute('aria-expanded', String(!notePanel.hidden))
      if (notePanel.hidden) return
      if (!note.value) note.value = referralNote(profile, { title: record.title, company: name() })
      showCount()
      note.focus()
    })
    note.addEventListener('input', showCount)
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(note.value)
        feedback.textContent = 'Copied. Paste it into your LinkedIn message and add the person’s name.'
      } catch {
        note.select()
        feedback.textContent = 'Press Ctrl+C (or ⌘C) to copy the selected note.'
      }
    })
    section.append(open, panel)
    return section
  }
  // Saved job -> Cold Email. The person reviews the company, then chooses
  // whether this one job's metadata is shared so the run can reference it.
  function outreachSection(record) {
    const section = make('div', '', 'tracker-outreach')
    const runLine = make('p', '', 'tracker-run'); runLine.hidden = true; runLine.dataset.applicationId = record.id
    const name = () => record.company || 'this company'
    const open = make('button', 'Find people at ' + name(), 'button button-small tracker-outreach-open'); open.type = 'button'
    open.setAttribute('aria-expanded', 'false')
    const panel = make('div', '', 'tracker-outreach-panel'); panel.hidden = true
    const label = make('label', 'Company', 'tracker-field')
    const company = make('input'); company.maxLength = 200; company.autocomplete = 'off'; company.value = record.company
    company.placeholder = 'Employer name'
    label.append(company)
    const hint = make('p', 'Orbit opens Cold Email with a LinkedIn search for ' + (record.title ? 'this role at ' : '') +
      'this company. You review the search and every draft there; nothing is sent. Linking shares only this job’s title, company and link with your Orbit account, never your form answers or profile.', 'tracker-meta')
    const actions = make('div', '', 'tracker-controls tracker-outreach-actions')
    const linkButton = make('button', '', 'button button-small'); linkButton.type = 'button'
    const plainButton = make('button', 'Open without linking', 'button button-small button-subtle'); plainButton.type = 'button'
    const feedback = make('p', '', 'tracker-meta'); feedback.setAttribute('role', 'status')
    const syncLabel = () => { linkButton.textContent = accountConnected() ? 'Link job & open Cold Email' : 'Connect Orbit to link this job' }
    actions.append(linkButton, plainButton)
    panel.append(label, hint, actions, feedback)
    open.addEventListener('click', () => {
      panel.hidden = !panel.hidden
      open.setAttribute('aria-expanded', String(!panel.hidden))
      syncLabel()
      if (!panel.hidden) company.focus()
    })
    async function proceed(link) {
      if (outreachBusy) return
      if (link && !accountConnected()) {
        feedback.textContent = 'Connect your Orbit account, authorize LinkedIn and Gmail, then link this job.'
        await request('openConnect').catch(error => { feedback.textContent = error.message })
        return
      }
      outreachBusy = true
      linkButton.disabled = plainButton.disabled = company.disabled = true
      ;(link ? linkButton : plainButton).setAttribute('aria-busy', 'true')
      feedback.textContent = link ? 'Sharing this job with your Orbit account…' : 'Opening Cold Email…'
      let opened = false
      try {
        let revision = record.revision
        if (company.value.trim() !== record.company) {
          const result = await request('applicationDetails', { id: record.id, company: company.value, expectedRevision: revision })
          revision = result.application.revision
        }
        const result = await request('applicationOutreach', { id: record.id, expectedRevision: revision, link })
        opened = true
        status(result.linked ? 'Cold Email opened with this job linked. Review the LinkedIn search and drafts in your workspace.'
          : 'Cold Email opened without a job link. Its LinkedIn search starts with this company and role; review it there.')
      } catch (error) {
        feedback.textContent = error.message || 'Could not open Cold Email for this job.'
      } finally {
        outreachBusy = false
        linkButton.disabled = plainButton.disabled = company.disabled = false
        linkButton.removeAttribute('aria-busy'); plainButton.removeAttribute('aria-busy')
        if (opened) await refresh()
      }
    }
    linkButton.addEventListener('click', () => { void proceed(true) })
    plainButton.addEventListener('click', () => { void proceed(false) })
    section.append(runLine, open, panel)
    return section
  }
  function updateRun(run) {
    lastRun = run || null
    for (const line of $('tracker-list').querySelectorAll('.tracker-run')) {
      const matched = runBelongsTo(lastRun, { id: line.dataset.applicationId }, links)
      line.hidden = !matched
      const text = matched ? linkedRunSummary(lastRun) : ''
      if (line.textContent !== text) line.textContent = text
    }
  }
  async function refresh() {
    const revision = ++refreshNumber
    try {
      const [data, local] = await Promise.all([request('applicationsList'), chrome.storage.local.get(AUTOPILOT_KEY)])
      if (revision !== refreshNumber) return
      const byPosting = receipts(local[AUTOPILOT_KEY])
      if (!Array.isArray(data?.records)) throw new Error('Local tracker is unavailable.')
      links = data.outreachLinks && typeof data.outreachLinks === 'object' ? data.outreachLinks : {}
      renderRecords(data.records, byPosting)
      const operation = data.currentFill
      const record = data.records.find(item => item.id === operation?.applicationId)
      const receipt = record && byPosting.get(canonicalPostingKey(postingIdentity(record.url)))
      const text = receiptLabels.get(receipt) || (!operation ? '' : operation.status === 'filling'
        ? 'Filling your selected form. You can keep this panel open or return later.'
        : operation.status === 'completed' ? completedLabels[operation.step] || completedLabels.page
          : operation.status === 'interrupted' ? 'The last fill was interrupted. Inspect the form before retrying; Orbit did not replay it.'
            : operation.status === 'no_form' ? 'The last page had no recognizable form. Its job link is in Tracker.'
              : 'The last fill could not be confirmed. Check the form before retrying.')
      lastFill = { text, url: receiptLabels.has(receipt) ? '' : record?.url || '' }
      showLastFill()
    } catch (error) { if (revision === refreshNumber) status(error.message || 'Could not load local applications.') }
  }
  function saveCurrent() {
    return action(async () => {
      const result = await request('applicationSaveCurrent')
      const message = result.duplicate ? 'This job is already in your local tracker.' : 'Job saved to your local tracker.'
      status(message); $('apply-task').textContent = message
      $('autofill-feedback').hidden = false
      $('autofill-feedback').dataset.kind = 'success'
      $('autofill-feedback').textContent = message
    })
  }
  $('tracker-save-current').addEventListener('click', () => { void saveCurrent() })
  $('apply-save-job').addEventListener('click', () => { void saveCurrent() })
  let historyTimer = 0
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== 'local') return
    // Tracker changed elsewhere, such as a queued application the person submitted.
    if (changes[APPLICATION_HISTORY_KEY]) { clearTimeout(historyTimer); historyTimer = setTimeout(() => { void refresh() }, 200) }
    const queue = changes[AUTOPILOT_KEY]
    if (!queue) return
    const before = receipts(queue.oldValue), after = receipts(queue.newValue)
    if (before.size !== after.size || [...after].some(([key, value]) => before.get(key) !== value)) void refresh()
  })
  $('tracker-refresh').addEventListener('click', () => { void refresh() })
  $('sync-workspace').addEventListener('click', () => { void request('openAccount').catch(error => { $('sync-status').textContent = error.message }) })
  function syncControls() {
    for (const id of ['sync-preview', 'sync-settings', 'sync-profile-enabled', 'sync-applications-enabled',
      'sync-transfer-profile', 'sync-transfer-applications', 'sync-replace-existing', 'sync-confirm']) $(id).disabled = syncBusy
    const chosen = $('sync-transfer-profile').checked || $('sync-transfer-applications').checked
    const settingsChanged = preview && ($('sync-profile-enabled').checked !== preview.settings.profileSyncEnabled ||
      $('sync-applications-enabled').checked !== preview.settings.applicationSyncEnabled)
    for (const id of ['sync-upload', 'sync-download']) $(id).disabled = syncBusy || !preview || settingsChanged || !chosen || !$('sync-confirm').checked
    if (preview) {
      $('sync-transfer-profile').disabled = syncBusy || !preview.settings.profileSyncEnabled
      $('sync-transfer-applications').disabled = syncBusy || !preview.settings.applicationSyncEnabled
    }
    $('sync-replace-existing').disabled = syncBusy || !preview?.settings.applicationSyncEnabled || !$('sync-transfer-applications').checked
  }
  async function syncAction(fn) {
    if (syncBusy) return
    syncBusy = true; syncControls()
    try { await fn() }
    catch (error) { preview = null; $('sync-status').textContent = error.message || 'Account sync is unavailable. Preview again before retrying.' }
    finally { syncBusy = false; syncControls() }
  }
  async function previewAccount() {
    preview = null
    $('sync-status').textContent = 'Checking account settings and revisions…'
    const result = await request('workspaceSyncPreview')
    if (!result?.previewId || !result?.settings) throw new Error('Account sync is unavailable on this backend yet. Your local data is unchanged.')
    preview = result
    $('sync-options').hidden = false
    $('sync-profile-enabled').checked = result.settings.profileSyncEnabled
    $('sync-applications-enabled').checked = result.settings.applicationSyncEnabled
    $('sync-transfer-profile').checked = $('sync-transfer-applications').checked = $('sync-replace-existing').checked = $('sync-confirm').checked = false
    $('sync-status').textContent = 'Connected account ' + result.workspaceId.slice(0, 12) + '… · ' +
      (result.settings.applicationSyncEnabled ? result.accountApplicationCount + ' shared jobs' : 'Account tracker sharing is off') +
      ' · ' + result.localApplicationCount + ' local jobs. ' +
      (result.settings.profileSyncEnabled ? result.profileAvailable ? 'An account profile is available.' : 'No shared profile is available.' : 'Account profile sharing is off.')
  }
  $('sync-preview').addEventListener('click', () => { void syncAction(previewAccount) })
  $('sync-settings').addEventListener('click', () => { void syncAction(async () => {
    if (!preview) throw new Error('Preview the connected account before changing its sharing settings.')
    await request('workspaceSyncSettings', { workspaceId: preview.workspaceId, expectedRevision: preview.settings.revision,
      profileSyncEnabled: $('sync-profile-enabled').checked, applicationSyncEnabled: $('sync-applications-enabled').checked })
    await previewAccount()
    $('sync-status').textContent += ' Sharing settings saved. No data was transferred.'
  }) })
  for (const direction of ['upload', 'download']) $('sync-' + direction).addEventListener('click', () => { void syncAction(async () => {
    if (!preview || !$('sync-confirm').checked) throw new Error('Preview the account and approve this transfer first.')
    const data = { workspaceId: preview.workspaceId, previewId: preview.previewId, direction,
      profile: $('sync-transfer-profile').checked, applications: $('sync-transfer-applications').checked,
      replaceExisting: direction === 'download' && $('sync-transfer-applications').checked && $('sync-replace-existing').checked,
      confirmed: $('sync-confirm').checked }
    preview = null; $('sync-confirm').checked = false
    $('sync-status').textContent = 'Transferring your selected data…'
    const result = await request('workspaceSyncTransfer', data)
    if (direction === 'download' && result.profileTransferred) onProfileDownload()
    await refresh()
    $('sync-status').textContent = (result.profileTransferred ? 'Profile copied. ' : '') + result.applicationsTransferred +
      ' job records transferred' + (result.applicationsPreserved ? '; ' + result.applicationsPreserved + ' existing local jobs preserved' : '') +
      (result.applicationsReplaced ? '; ' + result.applicationsReplaced + ' matching local jobs replaced with reviewed account versions' : '') +
      '. Preview again before another transfer.'
  }) })
  for (const id of ['sync-transfer-profile', 'sync-transfer-applications', 'sync-confirm']) $(id).addEventListener('change', syncControls)
  $('sync-replace-existing').addEventListener('change', () => { $('sync-confirm').checked = false; syncControls() })
  for (const id of ['sync-profile-enabled', 'sync-applications-enabled']) $(id).addEventListener('change', () => {
    $('sync-confirm').checked = false; syncControls()
  })
  syncControls()
  return { refresh, saveCurrent, updateRun, showLastFill }
}
