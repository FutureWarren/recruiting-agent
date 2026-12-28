// The Networking tab: the person on the open page, one button, one draft. What
// it says and does comes from Orbit's server (web-extension/person-draft.js).
import { createOrb, setOrb } from './orb.mjs'
const NOTE_MAX = 2000
const HOW = ['Open someone’s LinkedIn profile, or their page on a company site.', 'Click “Draft an email”.', 'Read it in your Gmail drafts and press Send.']
const STEPS = ['Reading the page', 'Finding their email', 'Writing the email', 'Saving it in Gmail']
const NOT_A_PERSON = /^(mail\.google\.com|chromewebstore\.google\.com|docs\.google\.com|calendar\.google\.com|accounts\.google\.com)$/

/** What the panel offers for a tab: a person's page, or nothing. Only the address and the tab's own title are read. */
export function personPage(url, title = '', own = '') {
  let page
  try { page = new URL(url) } catch { return null }
  if (page.protocol !== 'https:' || page.origin === own || NOT_A_PERSON.test(page.hostname)) return null
  const name = title.replace(/^\(\d+\+?\)\s*/, '').split(/\s+[|–—·]\s+|\s+-\s+/)[0].trim().slice(0, 90)
  if (/(^|\.)linkedin\.com$/.test(page.hostname)) return /^\/in\/[^/]+/.test(page.pathname) ? { name: name && name !== 'LinkedIn' ? name : 'this person', where: 'LinkedIn profile', profile: true } : null
  return { name: name || page.hostname.replace(/^www\./, ''), where: page.hostname.replace(/^www\./, '') }
}

export function createNetworkingUI({ root, ownOrigin, activeTab }) {
  let home = {}, state = null, asked = 0
  // What was typed belongs to the page it was typed for.
  const notes = new Map(), orb = createOrb(), body = document.createElement('div')
  body.className = 'people-body'
  root.replaceChildren(orb, body)
  const make = (tag, text, className) => {
    const element = document.createElement(tag)
    if (text) element.textContent = text
    if (className) element.className = className
    return element
  }
  const button = (text, onClick, className) => {
    const element = make('button', text, className)
    element.type = 'button'
    element.addEventListener('click', onClick)
    return element
  }
  const safe = link => { try { return link?.label && new URL(link.url).protocol === 'https:' ? link : null } catch { return null } }
  const anchor = (link, className) => Object.assign(make('a', link.label, className), { href: link.url, target: '_blank', rel: 'noopener' })
  async function send(action, extra = {}) {
    const answer = await chrome.runtime.sendMessage({ type: 'orbit-panel-person', action, ...extra })
    if (answer?.error) throw new Error(answer.error)
    if (answer?.home) home = answer.home
    else state = answer?.state || null
    render()
  }
  const failed = error => { state = { url: activeTab().url, view: { state: 'stopped', title: 'That did not work', text: error.message, retry: 'Try again' } }; render() }

  function start() {
    const tab = activeTab()
    // Chrome shows its question about a site only inside the click.
    const allowed = chrome.permissions?.request ? chrome.permissions.request({ origins: [new URL(tab.url).origin + '/*'] }).catch(() => false) : Promise.resolve(true)
    void allowed.then(granted => {
      if (!granted) throw new Error('Orbit can read this page only when you allow it.')
      const note = notes.get(tab.url) || ''
      notes.delete(tab.url)
      return send('start', { tabId: tab.id, note, name: personPage(tab.url, tab.title, ownOrigin)?.name })
    }).catch(failed)
  }
  function steps(list) {
    const items = make('ol', '', 'person-steps')
    for (const step of list) {
      const item = make('li', step.label)
      item.dataset.state = step.state
      if (step.state === 'now') item.setAttribute('aria-current', 'step')
      items.append(item)
    }
    return items
  }
  function howTo() {
    const card = make('section', '', 'fill-card how-card')
    const list = make('ol', '', 'how-steps')
    for (const line of home.how || HOW) list.append(make('li', line))
    card.append(list)
    return [intro('Write to anyone', home.about || 'One email at a time, to somebody you found yourself.'), card]
  }
  function intro(title, text) {
    const header = make('header', '', 'panel-intro')
    header.append(make('h1', title, 'panel-title'))
    if (text) header.append(make('p', text, 'panel-lead'))
    return header
  }
  // The website's task box: a few examples, room to write, one button.
  function offer(person) {
    const url = activeTab().url, card = make('section', '', 'composer'), field = make('div', '', 'composer-field'), foot = make('div', '', 'composer-foot')
    const label = make('label', home.noteLabel || 'What is it about?')
    const input = Object.assign(make('textarea', '', 'person-note'), { id: 'person-note', rows: 4, maxLength: NOTE_MAX, value: notes.get(url) || '',
      placeholder: home.noteExample || 'e.g. We met at the NYU career fair. Ask how they moved from consulting into banking.' })
    label.htmlFor = input.id
    label.append(make('span', 'Optional'))
    input.addEventListener('input', () => notes.set(url, input.value))
    // Return starts a new line, as in any larger text field.
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); start() } })
    field.append(label, input)
    foot.append(make('span', home.cost || ''), button(home.action || 'Draft an email', start, 'button button-primary composer-go'))
    card.append(field, foot)
    const examples = (home.examples || []).filter(example => example?.label && example.text)
    const parts = [intro(person.profile ? 'Write to ' + person.name : 'Write to someone on ' + person.where, home.lead || 'Say what the email is about, or leave it to Orbit.')]
    if (examples.length) {
      const row = make('div', '', 'composer-examples')
      row.setAttribute('role', 'group')
      row.setAttribute('aria-label', 'Examples')
      for (const example of examples) row.append(button(example.label, () => {
        // An example never wipes out what the person wrote.
        const own = input.value.trim(), text = !own || examples.some(other => other.text === own) ? example.text : own + '\n' + example.text
        input.value = text.slice(0, NOTE_MAX)
        notes.set(url, input.value)
        input.focus()
      }))
      parts.push(row)
    }
    parts.push(card, make('p', home.assurance || home.promise || 'Saved as a draft, never sent.', 'apply-promise'))
    return parts
  }
  function progress(view) {
    const card = make('section', '', 'fill-card person-card')
    card.dataset.state = view.state
    const header = intro(view.title, view.text)
    header.setAttribute('role', 'status')
    if (view.steps?.length) card.append(steps(view.steps))
    else if (view.state === 'working') card.append(steps((home.steps || STEPS).map((label, index) => ({ label, state: index ? 'next' : 'now' }))))
    if (view.choices?.length) {
      const list = make('div', '', 'person-choices')
      for (const person of view.choices) {
        const row = button('', () => void send('choose', { person: { name: person.name, company: person.company } }).catch(failed), 'todo-row')
        const words = make('span')
        words.append(make('strong', person.name), make('small', person.detail))
        row.append(words, make('span', '›', 'chev'))
        list.append(row)
      }
      card.append(list)
    }
    const link = safe(view.link)
    if (link) card.append(anchor(link, 'button button-primary'))
    if (view.retry) card.append(button(view.retry, () => void send('retry').catch(failed), link ? 'button-text' : 'button button-primary'))
    if (view.state !== 'working') card.append(button(view.state === 'done' ? 'Done' : 'Close', () => { state = null; void send('clear').catch(() => {}) }, 'button-text'))
    return [header, card]
  }
  function render() {
    const tab = activeTab(), person = personPage(tab.url, tab.title, ownOrigin)
    // An email in the works stays in view on every page; a finished one belongs to its page.
    const shown = state?.view && (state.busy || state.url === tab.url)
    const typing = document.activeElement?.classList.contains('person-note') ? document.activeElement.selectionEnd : null
    const key = JSON.stringify([shown ? state : person && [person, tab.url], home])
    if (root.dataset.key === key) return
    root.dataset.key = key
    setOrb(orb, !shown ? 'idle' : { working: 'working', done: 'success' }[state.view.state] || 'waiting')
    body.replaceChildren(...(shown ? progress(state.view) : person ? offer(person) : howTo()))
    const input = typing === null ? null : body.querySelector('.person-note')
    if (input) { input.focus(); input.setSelectionRange(typing, typing) }
    if (home.recent?.length && !shown) {
      const list = make('section', '', 'recent-people')
      list.append(make('h2', 'Recent drafts', 'list-title'))
      for (const row of home.recent) {
        const entry = safe({ label: row.name, url: row.url })
        if (!entry) continue
        const item = anchor({ ...entry, label: '' }, 'todo-row'), words = make('span')
        words.append(make('strong', row.name), make('small', row.detail))
        item.append(words, make('span', '›', 'chev'))
        list.append(item)
      }
      const all = safe(home.all)
      if (all) list.append(anchor(all, 'list-more'))
      body.append(list)
    }
  }
  async function open() {
    render()
    await send('get').catch(() => {})
    if (Date.now() - asked > 15_000) { asked = Date.now(); await send('home').catch(() => {}) }
  }
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== 'session' || !changes.personDraft) return
    const next = changes.personDraft.newValue
    state = next ? { url: next.url, busy: next.busy, view: next.view } : null
    if (state?.view?.state === 'done') { asked = Date.now(); void send('home').catch(() => {}) }
    render()
  })
  return { open, render }
}
