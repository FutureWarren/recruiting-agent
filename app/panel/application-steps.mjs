// Continuous multipage autofill (like Simplify's "Continuously autofill
// multipage forms"): after the person fills one page of an application, Orbit
// fills each next page when the person moves on to it.
//
// This file holds the page-side watcher. It runs in the extension's isolated
// world on the one tab where the person started filling. It never clicks,
// types or submits anything. It only notices that a different set of form
// fields is showing (Workday swaps the form in place after Save and Continue)
// and tells Orbit's service worker, which then fills that page.

export const CONTINUOUS_FILL_KEY = 'orbitAutofillContinuousV1'

// Shared worker-side interpretation of a read-only page observation. Keep
// this separate from serialized DOM functions and from mode-specific policy.
// A Review heading is a write lock, never proof that the page is ready.
export function applicationPageBlocker(page) {
  if (!page) return 'unreadable'
  if (page.reviewBlocker) return page.reviewBlocker
  if (page.captcha) return 'captcha'
  if (page.login) return 'login'
  if (page.errors?.length) return 'validation'
  if (page.incomplete) return 'unreadable'
  return ''
}

export function applicationStepKey(page) {
  return page?.stepKey || page?.fingerprint || ''
}

// `previousFields` are the controls of the page that was left. While they are
// still there, or nothing is, the next page has only been named, not drawn.
// `leftFields` names the same controls however long the next page took; it is
// empty when the page left showed only saved cards.
export function applicationAdvanceState(page, previousStep, previousFields, leftFields = previousFields) {
  const blocker = applicationPageBlocker(page)
  // A partial observation can be a transient render, not a new page.
  if (blocker === 'unreadable' && page?.incomplete && !page.reviewBlocker) return 'waiting'
  const step = applicationStepKey(page)
  // Oracle opens a new step with "This information is required." already on its
  // empty questions. With other fields showing under another step, those are
  // questions to answer, not a refusal of the page that was left.
  const opened = blocker === 'validation' && step && step !== previousStep && typeof leftFields === 'string' && page.fields && page.fields !== leftFields
  if (blocker && !opened) return 'blocked'
  if (!step || step === previousStep) return 'waiting'
  return previousFields && !page.review && (page.fields === '' || page.fields === previousFields) ? 'waiting' : 'advanced'
}

// A worker rechecks the heading in the sender's exact document before accepting
// a Review notification. Do not use the always-visible progress-bar labels.
export function isApplicationReview() {
  return [...document.querySelectorAll('main h1, main h2, main h3, [role="main"] h1, [role="main"] h2, [role="main"] h3, [data-automation-id="pageHeaderTitle"]')].some(node => {
    if (node.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="progressbar"], [data-automation-id*="progress" i], [hidden], [aria-hidden="true"], [inert]')) return false
    const rect = node.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden' &&
      /^(?:review|review application|review your application)$/i.test(String(node.textContent || '').replace(/\s+/g, ' ').trim())
  })
}

// Serialized into the page by chrome.scripting.executeScript, so it must stay
// self-contained. `fresh` means this document has not been filled yet (it was
// loaded by a navigation), so its first settled set of fields is reported.
export function watchApplicationSteps(sessionId, { fresh = false, settleMs = 800, maxWaitMs = 8000 } = {}) {
  const existing = globalThis.__orbitApplicationSteps
  if (existing) {
    existing.sessionId = sessionId
    return { installed: false, fields: existing.last.length }
  }
  const visible = element => {
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden' &&
      !element.closest('[hidden], [aria-hidden="true"], [inert]')
  }
  // Keep this predicate in sync with isApplicationReview: this function is
  // serialized alone by Chrome, and cannot call a module-level helper.
  const review = () => [...document.querySelectorAll('main h1, main h2, main h3, [role="main"] h1, [role="main"] h2, [role="main"] h3, [data-automation-id="pageHeaderTitle"]')].some(node =>
    visible(node) && !node.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="progressbar"], [data-automation-id*="progress" i]') &&
    /^(?:review|review application|review your application)$/i.test(String(node.textContent || '').replace(/\s+/g, ' ').trim()))
  const text = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  // Workday keeps the same route while swapping steps. Within a step,
  // expanding an education or language row can replace most of its fields.
  function stepKey() {
    const active = [...document.querySelectorAll('[aria-current="step"], [data-automation-id="progressBarActiveStep"]')].filter(visible)
    if (active.length === 1) {
      const item = active[0]
      const wording = (item.getAttribute('aria-label') || '') + ' ' + (item.textContent || '')
      const number = wording.match(/\bstep\s+(\d{1,2})\s+(?:of|\/)\s*(\d{1,2})\b/i)
      const index = Number(number?.[1] || item.getAttribute('aria-posinset'))
      const count = Number(number?.[2] || item.getAttribute('aria-setsize'))
      if (index > 0 && index <= count) return '' + index + '/' + count
    }
    const headings = document.querySelectorAll('[data-automation-id="pageHeaderTitle"], main :is(h1,h2,h3), [role="main"] :is(h1,h2,h3), h2, h3')
    const stepName = /^(?:my information|my experience|application questions(?:\s+\d+(?:\s+of\s+\d+)?)?|voluntary disclosures?|self[- ]identif(?:y|ication)|review(?: your application| application)?)$/i
    for (const node of headings) {
      if (!visible(node) || node.closest('nav, header, footer, aside, [role="navigation"], [role="progressbar"], [data-automation-id*="progress" i]')) continue
      const name = text(node.textContent)
      if (name && (stepName.test(name) || node.matches('[data-automation-id="pageHeaderTitle"]'))) return name.toLowerCase()
    }
    return ''
  }
  // Which fields are showing: identities, not values, so answering a question
  // or choosing an option never looks like a new page. Site headers and
  // navigation (search boxes, language pickers) are the same on every page.
  function signature() {
    const ids = new Set()
    for (const element of document.querySelectorAll('input:not([type="hidden"]), select, textarea, button[aria-haspopup="listbox"], [role="combobox"], [role="radiogroup"]')) {
      if (ids.size >= 80) break
      if (!visible(element) || element.closest('header, nav, [role="banner"], [role="navigation"]')) continue
      const group = element.closest('fieldset, [role="group"][aria-labelledby], [data-automation-id^="formField"]')
      const heading = group?.matches('fieldset') ? group.querySelector(':scope > legend')
        : group?.getAttribute('aria-labelledby') ? document.getElementById(group.getAttribute('aria-labelledby').split(/\s+/)[0])
          : group?.querySelector('label, legend')
      // The button's aria-label often includes its current selected value.
      // Use the stable question heading/label, never the selected option.
      const dynamicChoice = element.matches('button[aria-haspopup="listbox"], [role="combobox"], [role="radiogroup"]')
      const label = heading?.textContent || element.labels?.[0]?.textContent ||
        (dynamicChoice ? '' : element.getAttribute('aria-label') || '')
      ids.add([element.tagName, element.type || '', element.getAttribute('data-automation-id') || '', element.name || '', element.id || '', text(label)].join(':'))
    }
    return [...ids]
  }
  // A new page replaces most fields. Fields added or removed on the same page
  // (a revealed follow-up question, an added education entry) are not a new
  // page, unless the page more than doubles: a step that finished rendering late.
  function changed(before, after) {
    if (!after.length) return false
    if (!before.length) return true
    const old = new Set(before)
    const shared = after.filter(id => old.has(id)).length
    return shared < Math.min(before.length, after.length) / 2 ||
      (after.length >= 2 * before.length && after.length - before.length >= 4)
  }
  // The page the person just filled is the starting point, taken at once so a
  // quick Save and Continue is still seen. A freshly loaded page starts empty
  // and is looked at once it settles.
  const watcher = globalThis.__orbitApplicationSteps = { sessionId, step: fresh ? '' : stepKey(), last: fresh ? [] : signature(), timer: 0, forced: 0, observer: null }
  // The confirmation page ("Application Submitted") has no fields to fill but
  // ends continuous filling.
  const submitted = () => /\b(?:application (?:has been |was )?submitted|thank you for (?:applying|your application)|we(?:'|’)ve received your application|application received)\b/i
    .test(Array.from(document.querySelectorAll('h1, h2, h3, [role="heading"], [role="alert"], [role="status"]')).filter(visible).slice(0, 12).map(node => node.textContent?.slice(0, 120) || '').join(' '))
  function check() {
    clearTimeout(watcher.timer); clearTimeout(watcher.forced)
    watcher.timer = watcher.forced = 0
    if (!watcher.submitted && submitted()) {
      watcher.submitted = true
      chrome.runtime.sendMessage({ type: 'orbitApplicationStep', sessionId: watcher.sessionId, submitted: true }).catch(() => {})
      return
    }
    if (!watcher.review && review()) {
      watcher.review = true
      chrome.runtime.sendMessage({ type: 'orbitApplicationStep', sessionId: watcher.sessionId, review: true }).catch(() => {})
      return
    }
    if (watcher.review) return
    const now = signature()
    const step = stepKey()
    if (step && step === watcher.step) { watcher.last = now; return }
    // The step is named before its fields replace the old ones: look again
    // shortly. After four seconds they are taken as this page's own.
    if (step && watcher.step && now.length && now.join('|') === watcher.last.join('|')) {
      watcher.sameSince ||= Date.now()
      if (Date.now() - watcher.sameSince < 4000) { watcher.timer = setTimeout(check, 300); return }
    }
    watcher.sameSince = 0
    const addOrNext = [...document.querySelectorAll('button')].some(node => visible(node) &&
      /^(?:add|add another|save and continue|next)$/i.test(text(node.textContent)))
    if (step ? !now.length && !addOrNext : watcher.step || !changed(watcher.last, now)) return
    watcher.step = step
    watcher.last = now
    chrome.runtime.sendMessage({ type: 'orbitApplicationStep', sessionId: watcher.sessionId, fields: now.length, ...(step ? { step } : {}) }).catch(() => {})
  }
  // When the person moves on (Save and Continue, Next, Submit), remember their
  // answers to the questions Orbit's fill registered on this page, so the same
  // question can be answered for them next time. Read before the page changes.
  const moveOn = /^(?:save and continue|save & continue|save and next|continue|next|next step|submit|submit application|review|review application|review your application)$/i
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim()
  const unchosen = /^(?:select|choose|please|pick|--|—|none|search)/i
  function readAnswers() {
    const registry = Array.isArray(globalThis.__orbitAnswerRegistry) ? globalThis.__orbitAnswerRegistry.slice(0, 40) : []
    const labelOf = input => clean([...(input?.labels || [])].map(node => node.textContent).join(' ') || input?.getAttribute('aria-label'))
    const answers = []
    for (const entry of registry) {
      const element = entry?.element
      if (!element?.isConnected || typeof entry.label !== 'string') continue
      let answer = ''
      if (entry.kind === 'radio') answer = labelOf(entry.members?.find(item => item.isConnected && item.checked))
      else if (entry.kind === 'choice') answer = clean(entry.members?.find(item => item.getAttribute('aria-checked') === 'true')?.textContent)
      else if (entry.kind === 'select') {
        const option = element.options?.[element.selectedIndex]
        if (option && String(element.value || '').trim() && !unchosen.test(clean(option.textContent))) answer = clean(option.textContent)
      } else if (entry.kind === 'button') {
        const text = clean(element.textContent)
        if (!unchosen.test(text)) answer = text
      } else if (entry.kind === 'prompt') {
        const box = element.closest('[data-automation-id="multiselectInputContainer"]') || element.parentElement?.parentElement
        const pills = box ? [...box.querySelectorAll('[data-automation-id="selectedItem"], [class*="single-value" i], [class*="singlevalue" i]')] : []
        if (pills.length === 1) answer = clean(pills[0].textContent)
      } else if (entry.kind === 'text') answer = clean(element.value)
      if (answer && answer.length <= 200) answers.push({ label: entry.label, kind: entry.kind, answer })
    }
    return answers
  }
  watcher.onClick = event => {
    const target = event.target?.closest?.('button, [role="button"], input[type="submit"], input[type="button"]')
    if (!target || globalThis.__orbitApplicationSteps !== watcher) return
    const name = clean(target.textContent || target.value || target.getAttribute('aria-label'))
    const automation = target.getAttribute('data-automation-id') || ''
    if (!moveOn.test(name) && !/^(?:bottom-navigation-next-button|pageFooterNextButton)$/.test(automation)) return
    const answers = readAnswers()
    if (answers.length) chrome.runtime.sendMessage({ type: 'orbitApplicationAnswers', sessionId: watcher.sessionId, answers }).catch(() => {})
  }
  document.addEventListener('click', watcher.onClick, true)
  watcher.observer = new MutationObserver(() => {
    clearTimeout(watcher.timer)
    watcher.timer = setTimeout(check, settleMs)
    // A page that never stops changing (timers, animations) is still checked.
    if (!watcher.forced) watcher.forced = setTimeout(check, maxWaitMs)
  })
  watcher.observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true })
  if (fresh || review()) watcher.timer = setTimeout(check, settleMs)
  return { installed: true, fields: watcher.last.length }
}

// Serialized into the page when the person stops continuous filling.
export function stopApplicationSteps() {
  const watcher = globalThis.__orbitApplicationSteps
  if (!watcher) return { stopped: false }
  watcher.observer?.disconnect()
  if (watcher.onClick) document.removeEventListener('click', watcher.onClick, true)
  clearTimeout(watcher.timer); clearTimeout(watcher.forced)
  delete globalThis.__orbitApplicationSteps
  return { stopped: true }
}
