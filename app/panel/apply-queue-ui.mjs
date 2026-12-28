import { AUTOPILOT_KEY } from './application-autopilot.mjs'
import { postingLink, SUPPORTED_SITES } from './autopilot-postings.mjs'
import { CONFIRMED_SUBMIT_ALLOWED } from './store-policy.mjs'
import { inferJobDetails } from './application-history.mjs'
import { stopNote } from './application-pause.mjs'
import { AI_DAILY_LIMIT_KEY, dailyLimitNotice } from './question-match.mjs'
import { SERVER_SETTINGS_KEY, applySettings } from './server-settings.mjs'

// The apply queue in the side panel. The person adds jobs from their pages;
// Orbit fills each application in a background tab and stops before Submit.
// Everything waiting for the person is in one place: questions to answer once
// for every application that asks them, then a walk through the applications
// that are ready for them to check and submit.
const GROUPS = [
  ['filling', 'Filling', ['queued', 'applying', 'advancing']],
  ['attention', 'Needs you', ['attention']],
  ['review', 'Ready for you to submit', ['review']],
  ['applied', 'Applied', ['submitted', 'confirming', 'uncertain']]
]
const STATE_TEXT = {
  queued: 'Waiting to start', applying: 'Filling the form', advancing: 'Moving to the next page',
  confirming: 'Waiting for the employer’s receipt', uncertain: 'Not confirmed. Check the employer portal.'
}

export function queueableLink(url) {
  try { return postingLink(url) } catch { return null }
}

// `simple`: the Orbit website's panel. Under the page card stands only what is
// going on, and each application offers its one next step.
export function createApplyQueueUI({ $, request, activeTab, notify = () => {}, simple = false, changed = () => {} }) {
  let state = null, limit = '', busy = false, walk = null, renderTimer = 0
  const make = (tag, text, className) => {
    const element = document.createElement(tag)
    if (text) element.textContent = text
    if (className) element.className = className
    return element
  }
  const button = (text, onClick, className = 'button button-small') => {
    const element = make('button', text, className)
    element.type = 'button'
    element.addEventListener('click', () => { void onClick() })
    return element
  }
  const status = text => { $('queue-status').textContent = text }
  const nameOf = job => job.title || job.employer || (() => { try { return new URL(job.url).hostname } catch { return 'Application' } })()
  async function act(fn) {
    if (busy) return
    busy = true
    status('')
    try { await fn() } catch (error) { status(error.message || 'Orbit could not update the queue.') }
    finally { busy = false; await refresh() }
  }

  // The page card: Add to apply queue on a job page Orbit can apply to.
  function renderPage(url) {
    $('apply-queue-add').hidden = !queueableLink(url)
  }
  const listed = () => (state?.jobs || []).filter(job => !['excluded', 'skipped'].includes(job.status))
  function has(url) {
    const link = queueableLink(url)
    return Boolean(link) && listed().some(job => job.scope === link.scope)
  }
  // What Orbit's ring shows: at work, waiting for the person, or at rest.
  const mood = () => listed().some(job => GROUPS[0][2].includes(job.status)) ? 'working' : state?.questions?.length || listed().some(job => ['attention', 'review'].includes(job.status)) ? 'waiting' : 'idle'
  if (simple) $('queue-title').textContent = 'Your applications'
  $('apply-queue-add').addEventListener('click', () => {
    const tab = activeTab()
    const link = queueableLink(tab?.url)
    if (!link) { notify('Orbit can queue job pages on ' + SUPPORTED_SITES + '. Use Autofill on this page instead.', true); return }
    // Must start inside the click for Chrome to show its prompt.
    const permission = chrome.permissions?.request
      ? chrome.permissions.request({ origins: [new URL(link.url).origin + '/*'] }).catch(() => false) : Promise.resolve(true)
    void act(async () => {
      if (!await permission) { notify('Orbit needs your permission for this site to fill the application. Choose ' + (simple ? 'Apply with Orbit' : 'Add to apply queue') + ' again and allow it.', true); return }
      const title = inferJobDetails(tab.url, tab.title || '').title || ''
      const result = await request('queueAdd', { url: tab.url, title })
      if (simple) return
      notify(result?.added === false ? 'This job is already in your apply queue.'
        : 'Added to your apply queue. Orbit fills it in the background and tells you when it needs you.')
    }).catch(() => {})
  })

  function questionCard(question) {
    const card = make('form', '', 'queue-question')
    card.append(make('p', question.label, 'queue-question-label'))
    const count = question.scopes.length
    card.append(make('p', count > 1 ? `Asked by ${count} applications` : 'Asked by 1 application', 'queue-meta'))
    const row = make('div', '', 'queue-answer-row')
    const give = answer => act(async () => {
      const result = await request('queueAnswer', { label: question.label, answer })
      const resumed = result?.resumed || 0, left = result?.left || 0
      status(resumed ? `Saved. ${resumed === 1 ? 'Orbit is continuing with the application' : `Orbit is continuing with ${resumed} applications`}.` : left ? `Saved. ${left === 1 ? '1 more question' : left + ' more questions'} to answer.` : 'Saved.')
    })
    // The form's own choices: one click answers.
    if (question.options) {
      row.classList.add('queue-choices')
      row.setAttribute('role', 'group')
      row.setAttribute('aria-label', 'Answers to: ' + question.label)
      row.append(...question.options.map(option => button(option, () => give(option))))
      card.append(row)
      return card
    }
    const input = make('input')
    input.type = 'text'; input.maxLength = 1000; input.autocomplete = 'off'
    input.setAttribute('aria-label', 'Answer to: ' + question.label)
    const save = make('button', 'Save answer', 'button button-small button-primary')
    save.type = 'submit'
    row.append(input, save)
    card.append(row)
    card.addEventListener('submit', event => {
      event.preventDefault()
      void give(input.value)
    })
    return card
  }

  function jobCard(job, group) {
    const card = make('article', '', 'queue-card')
    card.dataset.scope = job.scope
    card.append(make('p', nameOf(job), 'queue-title'))
    const stop = stopNote(job)
    const detail = group === 'attention' ? (stop ? stop.title + '. ' + (stop.asks.length ? stop.text.replace('Answer here.', 'Answer above or on the page.') : stop.text) : 'This application needs you.')
      : group === 'review' ? (CONFIRMED_SUBMIT_ALLOWED ? 'Filled. Open it to check, then confirm, or submit it yourself.' : 'Filled. Check it, then submit it yourself.')
        : group === 'applied' ? (job.status === 'submitted' ? (job.claimedAt ? 'Submitted · employer confirmed receipt' : job.reason || 'Submitted') : STATE_TEXT[job.status])
          : job.waiting ? 'Waiting: open this application’s tab so Orbit can go on.' : STATE_TEXT[job.status] || ''
    if (detail) card.append(make('p', simple && group === 'review' ? job.viewedAt ? 'Checked it? Orbit presses Submit once.' : 'Filled in. Take a look before it goes out.' : detail, 'queue-meta'))
    const actions = make('div', '', 'queue-actions')
    if (group === 'attention') {
      for (const ask of stop?.asks || []) if (!(state?.questions || []).some(question => question.label === ask.label)) card.append(make('p', ask.label, 'queue-ask'))
      actions.append(button(stop?.title.startsWith('Sign in') ? 'Open to sign in' : 'Open', () => act(() => request('queueOpen', { scope: job.scope })), 'button button-small button-primary'),
        button('Continue', () => act(async () => { await request('queueRetry', { scope: job.scope }); status('Orbit is continuing this application.') }), 'button button-small button-subtle'))
    }
    if (group === 'review' && simple) {
      const look = first => button(first ? 'Check it' : 'Open', () => act(() => request('queueOpen', { scope: job.scope })), 'button button-small' + (first ? ' button-primary' : ''))
      if (job.viewedAt && CONFIRMED_SUBMIT_ALLOWED) actions.append(confirmButton(job, 'button button-small button-primary'), look(false))
      else actions.append(look(true))
      if (job.viewedAt) actions.append(button('I submitted it', () => act(() => request('queueMarkSubmitted', { scope: job.scope })), 'button-text'))
    } else if (group === 'review') {
      actions.append(button('Open', () => act(async () => { await request('queueOpen', { scope: job.scope }); walk = { scope: job.scope } }), 'button button-small button-primary'))
      if (CONFIRMED_SUBMIT_ALLOWED) actions.append(confirmButton(job))
      actions.append(button('I submitted it', () => act(() => request('queueMarkSubmitted', { scope: job.scope })), 'button button-small button-subtle'))
    }
    if (group !== 'applied' || !job.claimedAt) {
      actions.append(button('Remove', () => act(() => request('queueRemove', { scope: job.scope })), 'button-text'))
    }
    card.append(actions)
    return card
  }
  // Confirm and submit: available once the person opened the application to
  // check it. The first click asks again; the second has Orbit click that one
  // application's Submit button, once.
  function confirmButton(job, className = 'button button-small') {
    const label = simple ? 'Submit' : 'Confirm and submit'
    const element = make('button', label, className)
    element.type = 'button'
    element.disabled = !job.viewedAt
    if (!job.viewedAt) element.title = 'Open it and check it first.'
    let armed = 0
    element.addEventListener('click', () => {
      if (!armed) {
        element.textContent = 'Submit this application?'
        element.classList.add('button-danger')
        armed = setTimeout(() => { armed = 0; element.textContent = label; element.classList.remove('button-danger') }, 6000)
        return
      }
      clearTimeout(armed); armed = 0
      void act(async () => {
        await request('queueConfirmSubmit', { scope: job.scope })
        status('Submitted at your request. Orbit is checking for the employer’s receipt.')
        if (walk?.scope === job.scope) {
          walk = await request('queueReviewNext', { after: job.scope })
          if (!walk) status('Submitted at your request. That was the last application to review.')
        }
      })
    })
    return element
  }
  const readyJobs = () => (state?.jobs || []).filter(job => job.status === 'review' && !job.claimedAt).sort((a, b) => a.addedAt - b.addedAt)

  function renderWalk() {
    const bar = $('queue-walk')
    const ready = readyJobs()
    if (!walk) { bar.hidden = true; return }
    const job = (state?.jobs || []).find(item => item.scope === walk.scope)
    bar.hidden = false
    const position = ready.findIndex(item => item.scope === walk.scope)
    if (job?.status === 'submitted') {
      $('queue-walk-text').textContent = `Submitted: ${nameOf(job)}. ${ready.length ? 'Next one?' : 'That was the last one.'}`
    } else if (position < 0) {
      $('queue-walk-text').textContent = ready.length ? 'Continue with the next application.' : 'Nothing left to review.'
    } else {
      $('queue-walk-text').textContent = `Reviewing ${position + 1} of ${ready.length}: ${nameOf(job)}. ` +
        (CONFIRMED_SUBMIT_ALLOWED ? 'Check every answer, then choose Confirm and submit, or press Submit on the page.' : 'Check every answer, then press Submit on the page.')
    }
    const confirmSlot = $('queue-walk-confirm')
    confirmSlot.replaceChildren(...(CONFIRMED_SUBMIT_ALLOWED && position >= 0 && job ? [confirmButton(job, 'button button-small button-primary')] : []))
    $('queue-walk-submitted').hidden = position < 0
    $('queue-walk-next').hidden = !ready.length || position >= 0 && ready.length === 1
  }

  function render() {
    const section = $('apply-queue')
    section.hidden = false
    const jobs = listed()
    if (simple) section.hidden = !jobs.length && !state?.questions?.length && !limit && !$('queue-status').textContent
    const groups = $('queue-groups')
    groups.replaceChildren()
    if (limit) {
      const notice = make('p', limit, 'queue-meta')
      notice.id = 'queue-ai-limit'
      groups.append(notice)
    }
    if (!jobs.length && !simple) {
      groups.append(make('p', 'Your apply queue is empty. Open a job page on ' + SUPPORTED_SITES + ' and choose Add to apply queue.', 'tracker-empty'))
    }
    for (const [key, title, statuses] of simple ? [GROUPS[1], GROUPS[2], GROUPS[0], GROUPS[3]] : GROUPS) {
      const members = jobs.filter(job => statuses.includes(job.status)).sort((a, b) => a.addedAt - b.addedAt)
      if (!members.length) continue
      // The whole history is on the website's sheet.
      const shown = simple && key === 'applied' ? members.slice(-3) : members
      const block = make('section', '', 'queue-group')
      block.dataset.group = key
      block.append(make('h3', `${simple && key === 'review' ? 'Check and submit' : title} · ${members.length}`, 'queue-group-title'))
      for (const job of shown) block.append(jobCard(job, key))
      groups.append(block)
    }
    const questions = state?.questions || []
    const box = $('queue-questions')
    box.replaceChildren()
    box.hidden = !questions.length
    if (questions.length) {
      box.append(make('h3', questions.length === 1 ? '1 question to answer' : `${questions.length} questions to answer`, 'queue-group-title'))
      box.append(make('p', simple ? 'Answer once. Orbit uses it wherever it is asked.' : 'Answer once. Orbit saves the answer with your profile and fills it in every application that asks.', 'queue-meta'))
      for (const question of questions) box.append(questionCard(question))
    }
    $('queue-review').hidden = simple || !readyJobs().length || Boolean(walk)
    $('queue-review').textContent = `Start review (${readyJobs().length})`
    renderWalk()
    changed()
  }

  async function refresh() {
    const saved = await Promise.resolve(chrome.storage?.local?.get?.([AI_DAILY_LIMIT_KEY, SERVER_SETTINGS_KEY])).catch(() => null)
    limit = dailyLimitNotice(saved?.[AI_DAILY_LIMIT_KEY])
    applySettings(saved?.[SERVER_SETTINGS_KEY]?.settings)
    try { state = await request('queueStatus'); render() }
    catch (error) { status(error.message || 'Could not load the apply queue.') }
  }
  $('queue-review').addEventListener('click', () => { void act(async () => { walk = await request('queueReviewNext', { after: '' }) }) })
  $('queue-walk-next').addEventListener('click', () => { void act(async () => { walk = await request('queueReviewNext', { after: walk?.scope || '' }) }) })
  $('queue-walk-submitted').addEventListener('click', () => {
    void act(async () => {
      const done = walk?.scope
      if (!done) return
      await request('queueMarkSubmitted', { scope: done })
      walk = await request('queueReviewNext', { after: done })
      if (!walk) status('All done. Every application in the queue was submitted.')
    })
  })
  $('queue-walk-done').addEventListener('click', () => { walk = null; render() })
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== 'local' || !changes[AUTOPILOT_KEY] && !changes[AI_DAILY_LIMIT_KEY]) return
    clearTimeout(renderTimer)
    renderTimer = setTimeout(() => { void refresh() }, 150)
  })
  return { refresh, renderPage, has, mood }
}
