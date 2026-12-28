// When an application stops for the person: what it needs, in the same words in
// the side panel, on the website and on the application's own page. Nothing here
// decides an answer; it only says what is missing and notices when it is done.
import { stopWords, word } from './server-settings.mjs'

// Why an application paused. `kind` says what ends the pause without a click:
// sign_in  the application is showing again      human  the human check is gone
// page     the page changed after the person     ''     only Continue
// The first sentence of each text also tells the website whether the application
// is still waiting (its credits stay held) or could not be filled in (free).
const STOPS = {
  login: ['sign_in', 'Sign in to continue', 'This site asks you to sign in or create an account. Do that on the application page. Orbit continues on its own once you’re in.'],
  register: ['sign_in', 'Create your account', 'This site needs an account first. Orbit filled in your name and contact details. Choose a password, read the terms and create the account. Orbit continues on its own after that.'],
  login_failed: ['sign_in', 'Sign in to continue', 'Your saved Workday login did not sign in on this site. Sign in or create an account on the application page. Orbit continues on its own once you’re in.'],
  account_create: ['sign_in', 'Create your account', 'Orbit filled this Workday site’s form with your saved email and password. If you agree to the terms, tick the box and choose Create Account. Orbit continues on its own after that.'],
  account_verify: ['sign_in', 'Confirm your email', 'Workday sent a verification email. Open it, confirm your account, then sign in on the application page. Orbit continues on its own once you’re in.'],
  away: ['sign_in', 'Finish this step', 'The tab left this posting, often to sign in. Finish that step there. Orbit continues on its own once the application is back.'],
  captcha: ['human', 'Show that you’re human', 'This site asks you to prove you’re human. Do that on the application page. Orbit continues on its own after that.'],
  unreadable: ['page', 'Check this page', 'Orbit could not read this page. Check it, then choose Continue.'],
  no_forward: ['page', 'Move on to the next page', 'Orbit could not find this page’s Next or Continue button. Choose it yourself. Orbit continues on its own on the next page.']
}
export const pauseKind = why => STOPS[why]?.[0] ?? 'page'
export const pauseText = why => STOPS[why]?.[2] || ''

// Numbers that identify a person are only ever entered by the person.
const ID_NUMBER = /\b(?:social security|ssn|passport|national (?:id|identity|insurance)|tax(?:payer)? (?:id|identification)|(?:id|identity|driver.?s? licen[cs]e) (?:number|no))\b/i
export const isIdNumber = label => ID_NUMBER.test(String(label || ''))
// Answering these on the page is not enough: the person reads them, then Continue.
const READ_FIRST = new Set(['ai_draft', 'work_history', 'work_dates', 'resume'])
export const endsByAnswering = needs => needs.length > 0 && needs.every(need => !READ_FIRST.has(need.why))

const plain = text => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()
// Only a very long question is shortened, ending in an ellipsis: the person
// has to read all of what they answer.
export const sameQuestion = (one, two) => {
  const [a, b] = [plain(one), plain(two)]
  const begins = (short, full) => short.endsWith('…') && short.length >= 60 && full.startsWith(short.slice(0, -1).trimEnd())
  return a === b || begins(a, b) || begins(b, a)
}
export const shortQuestion = label => { const text = String(label || ''); return text.length > 300 ? text.slice(0, 299).trimEnd() + '…' : text }

// { title, text, asks, auto } for an application that waits for the person.
export function stopNote(job) {
  if (job?.status !== 'attention') return null
  const needs = (Array.isArray(job.needs) ? job.needs : []).filter(need => need?.label)
  if (needs.length) {
    const auto = endsByAnswering(needs), one = needs.length === 1
    const title = needs.every(need => need.why === 'ai_draft') ? word(one ? 'oneDraft' : 'manyDrafts', needs.length)
      : needs.every(need => need.why === 'resume') ? word('addResume') : word(one ? 'oneQuestion' : 'manyQuestions', needs.length)
    return { title, auto, asks: needs.map(need => ({ label: need.label, own: isIdNumber(need.label), ...(need.why !== 'ai_draft' && need.options?.length ? { options: need.options } : {}) })),
      text: (needs.some(need => isIdNumber(need.label)) ? word('idNumbers') + ' ' : '') +
        word(auto ? 'answerHere' : 'readFirst') }
  }
  // job.reason keeps the built-in words (the website's prices read them); only
  // what the person sees follows the website's file.
  const stop = STOPS[job.pauseWhy], said = stopWords(job.pauseWhy)
  return { title: said?.title || stop?.[1] || word('checkPage'), text: said?.text || job.reason || stop?.[2] || word('checkPageText'), asks: [], auto: Boolean(job.pause) && stop?.[0] !== 'page' }
}

// Orbit's card on the application's own page. Serialized into the page's
// isolated world, so it must stay self-contained. While Orbit works it takes no
// clicks; it never covers a click Orbit makes. null takes it away.
export function applicationCard(note) {
  if (window.top !== window) return false
  const slot = '__orbitApplicationCardV1'
  let ui = globalThis[slot]
  if (!note) { ui?.mark?.cancel(); ui?.host.remove(); delete globalThis[slot]; return true }
  const next = JSON.stringify(note)
  if (!ui) {
    const host = document.createElement('orbit-application')
    host.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483646;display:block;pointer-events:none'
    const root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet()
    sheet.replaceSync(`
      *{box-sizing:border-box}
      .card{width:min(320px,calc(100vw - 32px));padding:14px 14px 14px 12px;display:grid;grid-template-columns:36px 1fr auto;column-gap:10px;border-radius:16px;
        background:#fff;color:#1d1d1f;border:1px solid rgba(0,0,0,.1);box-shadow:0 12px 40px rgba(20,19,28,.2);
        font:400 13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
      .stopped,.ready{pointer-events:auto}
      .ring{position:relative;width:36px;height:36px}
      svg{display:block;width:36px;height:36px;overflow:visible}
      .track{fill:none;stroke:#17161f;stroke-width:9}
      .moon{fill:#5c5cf2;stroke:#fff;stroke-width:5}
      .turn{transform-origin:50px 50px}
      .working .turn{animation:turn 1.5s linear infinite}
      .stopped .moon{fill:#e08a1e}.ready .moon{fill:#1f8a5b}
      .stopped .turn{animation:wait 1.8s ease-in-out infinite}
      @keyframes turn{to{transform:rotate(360deg)}}
      @keyframes wait{0%,100%{opacity:1}50%{opacity:.35}}
      h2{margin:0;padding-top:1px;font-size:14px;font-weight:650;line-height:1.35}
      p{margin:3px 0 0;color:#55545f}
      .body{min-width:0;align-self:center}
      ul{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:6px}
      .choices{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
      .choice{all:unset;cursor:pointer;padding:7px 14px;border-radius:10px;border:1px solid rgba(0,0,0,.14);background:#fff;font-weight:600;overflow-wrap:anywhere}
      .choice:hover{background:#f1f1f5}.choice:disabled{opacity:.5;cursor:default}
      li .ask{all:unset;box-sizing:border-box;width:100%;cursor:pointer;padding:8px 10px;border-radius:10px;background:#fbf5e9;color:#1d1d1f;font-weight:550;overflow-wrap:anywhere}
      li .ask:hover{background:#f7ecd5}
      .go{all:unset;cursor:pointer;margin-top:12px;padding:8px 14px;border-radius:10px;background:#f1f1f5;font-weight:600}
      .go:hover{background:#e7e7ee}
      .hide{all:unset;cursor:pointer;width:24px;height:24px;border-radius:50%;text-align:center;font-size:17px;line-height:22px;color:#77767f}
      .hide:hover{background:#f1f1f5}
      button:focus-visible{outline:3px solid #5c5cf2;outline-offset:2px}
      .small{width:auto;grid-template-columns:36px;padding:8px;border-radius:50%;cursor:pointer}
      .small .body,.small .hide{display:none}
      @media (prefers-reduced-motion:reduce){.turn{animation:none!important}}
    `)
    root.adoptedStyleSheets = [sheet]
    ui = globalThis[slot] = { host, root, small: false, shown: '' }
  }
  // Showing the same card again changes nothing, so its motion never jumps.
  if (ui.host.parentNode !== document.documentElement) document.documentElement.append(ui.host)
  if (ui.shown === next) return true
  if (!ui.shown || JSON.parse(ui.shown).state !== note.state) ui.small = false
  const first = ui.shown === '' || JSON.parse(ui.shown).state !== note.state
  ui.shown = next
  ui.mark?.cancel()
  const make = (tag, name, text) => { const node = document.createElement(tag); if (name) node.className = name; if (text) node.textContent = text; return node }
  const shape = (tag, values, parent) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(values)) node.setAttribute(key, value); parent.append(node); return node }
  const card = make('section', 'card ' + note.state), ring = make('div', 'ring'), body = make('div', 'body')
  const svg = shape('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, ring)
  shape('circle', { class: 'track', cx: 50, cy: 50, r: 33.6 }, svg)
  shape('circle', { class: 'moon', cx: 73.8, cy: 26.2, r: 12 }, shape('g', { class: 'turn' }, svg))
  card.setAttribute('aria-label', 'Orbit')
  body.setAttribute('role', 'status')
  body.append(make('h2', '', note.title), make('p', '', note.text))
  // The question itself, where the page asks it.
  const find = label => {
    const start = label.replace(/^Check the AI draft: /, '').replace(/…$/, '').trimEnd().toLowerCase()
    const entries = globalThis.__orbitAgentFields instanceof Map ? [...globalThis.__orbitAgentFields.values()] : []
    const entry = entries.find(item => item?.element?.isConnected && String(item.label || '').replace(/\s+/g, ' ').trim().toLowerCase().startsWith(start))
    if (entry) return entry.element
    return [...document.querySelectorAll('label, legend, h3, h4, p, span')].find(node => node.getClientRects().length && String(node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase().startsWith(start)) || null
  }
  // Outlined for as long as Orbit waits for it. An animation: nothing is written
  // to the page, and cancelling it leaves the page as it was.
  const go = (label, scroll = true) => {
    const element = find(label)
    if (!element) return
    ui.mark?.cancel()
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const block = element.closest('fieldset, [data-automation-id^="formField"], [role="group"], [role="radiogroup"]') || element.closest('label, div') || element
    if (scroll) block.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' })
    const line = alpha => ({ outline: `3px solid rgba(224,138,30,${alpha})`, outlineOffset: '6px', borderRadius: '6px' })
    ui.mark = block.animate([line(1), line(calm ? 1 : .35)], { duration: 1400, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' })
  }
  if (note.asks?.length) {
    const list = make('ul')
    for (const ask of note.asks.slice(0, 5)) {
      const item = make('li'), show = make('button', 'ask', ask.label)
      show.type = 'button'
      show.addEventListener('click', event => { if (event.isTrusted) go(ask.label) })
      item.append(show)
      // The form's own choices: the person answers with one click.
      if (ask.options?.length) {
        const choices = make('div', 'choices')
        choices.setAttribute('role', 'group')
        choices.setAttribute('aria-label', 'Answers to: ' + ask.label)
        for (const option of ask.options) {
          const choice = make('button', 'choice', option)
          choice.type = 'button'
          choice.addEventListener('click', event => {
            if (!event.isTrusted) return
            const all = [...choices.children]
            for (const one of all) one.disabled = true
            const again = () => { for (const one of all) one.disabled = false }
            chrome.runtime.sendMessage({ type: 'orbitQueueAnswer', label: ask.label, answer: option }).then(reply => { if (!reply?.ok) again() }, again)
          })
          choices.append(choice)
        }
        item.append(choices)
      }
      list.append(item)
    }
    body.append(list)
    if (note.asks.length > 5) body.append(make('p', '', `and ${note.asks.length - 5} more on this page`))
  }
  // A click on an answer already goes on: no second button to wonder about.
  if (note.state === 'stopped' && !(note.auto && note.asks?.length && note.asks.every(ask => ask.options?.length))) {
    const more = make('button', 'go', 'Continue')
    more.type = 'button'
    more.addEventListener('click', event => {
      if (!event.isTrusted) return
      more.textContent = 'Continuing…'
      chrome.runtime.sendMessage({ type: 'orbitQueueContinue' }).catch(() => {})
    })
    body.append(more)
  }
  card.append(ring, body)
  if (note.state !== 'working') {
    const hide = make('button', 'hide', '×')
    hide.type = 'button'
    hide.setAttribute('aria-label', 'Make smaller')
    const size = small => { ui.small = small; card.classList.toggle('small', small) }
    hide.addEventListener('click', event => { if (event.isTrusted) { event.stopPropagation(); size(true) } })
    card.addEventListener('click', event => { if (event.isTrusted && ui.small) size(false) })
    card.append(hide)
    size(ui.small)
  }
  ui.root.replaceChildren(card)
  if (note.state === 'stopped' && note.asks?.length) go(note.asks[0].label, first)
  return true
}

// After the person clicks or types in an application's tab, Orbit looks at the
// page again: it may show the employer's receipt, or what was missing is there.
// The watcher only says that something happened, never what. It waits until the
// person has stopped typing and left the text box. Self-contained, see above.
export function watchApplication() {
  if (globalThis.__orbitQueueWatch) return
  let timers = [], typed = 0
  const writing = () => {
    const box = document.activeElement
    return Boolean(box && document.hasFocus() && Date.now() - typed < 60_000 && box.matches?.('textarea, [contenteditable="true"], input:not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"])'))
  }
  const tell = () => { chrome.runtime.sendMessage({ type: 'orbitQueueActivity' }).catch(() => {}) }
  const later = delays => { for (const timer of timers) clearTimeout(timer); timers = delays.map(ms => setTimeout(tell, ms)) }
  const ping = () => later([1500, 4000, 9000, 20_000])
  globalThis.__orbitQueueWatch = ping
  globalThis.__orbitQueueWriting = writing
  document.addEventListener('click', ping, true)
  document.addEventListener('submit', ping, true)
  document.addEventListener('change', ping, true)
  document.addEventListener('input', event => { if (event.isTrusted) { typed = Date.now(); later([61_000]) } }, true)
  document.addEventListener('focusout', event => { if (typed) { typed = 0; ping() } }, true)
}
export const personIsWriting = () => globalThis.__orbitQueueWriting?.() === true
