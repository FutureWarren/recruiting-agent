// The side panel on the website. The extension shows this page in its panel and
// answers the few things it may ask for; this file gives the panel's code the
// parts of `chrome` it uses. Opened anywhere else, it goes to the workspace.
const VERSION = 1
const home = String(location.ancestorOrigins?.[0] || '')

function connect() {
  return new Promise(resolve => {
    window.addEventListener('message', function hear(event) {
      if (event.source !== window.parent || event.origin !== home || event.data?.orbitPanel !== VERSION || !event.ports[0]) return
      window.removeEventListener('message', hear)
      resolve({ port: event.ports[0], ...event.data })
    })
    window.parent.postMessage({ orbitPanel: VERSION }, home)
  })
}

function bridge({ port, id, manifest }) {
  let last = 0
  const waiting = new Map()
  const event = () => {
    const listeners = new Set()
    return { addListener: one => void listeners.add(one), removeListener: one => void listeners.delete(one), hasListener: one => listeners.has(one),
      tell: args => { for (const one of [...listeners]) try { one(...args) } catch (error) { console.error(error) } } }
  }
  const events = { message: event(), storage: event(), activated: event(), updated: event() }
  port.onmessage = ({ data }) => {
    if (data.event) { events[data.event]?.tell(data.args); return }
    const one = waiting.get(data.id)
    waiting.delete(data.id)
    if (one) 'error' in data ? one.reject(new Error(data.error)) : one.resolve(data.value)
  }
  const call = (name, ...args) => new Promise((resolve, reject) => { waiting.set(++last, { resolve, reject }); port.postMessage({ id: last, call: name, args }) })
  const area = name => ({ get: keys => call('get', name, keys), set: values => call('set', name, values), remove: keys => call('remove', name, keys) })
  const own = `chrome-extension://${id}/`
  return {
    runtime: { id, getManifest: () => manifest, getURL: path => own + path, sendMessage: message => call('message', message), onMessage: events.message },
    storage: { local: area('local'), session: area('session'), onChanged: events.storage },
    tabs: { query: query => call('tabs', query), get: tab => call('tab', tab), create: ({ url }) => call('open', url.startsWith(own) ? 'orbit:' + url.slice(own.length) : url),
      onActivated: events.activated, onUpdated: events.updated },
    permissions: { request: ({ origins }) => call('allow', origins) },
    debugger: {}
  }
}

if (window.parent === window || !home.startsWith('chrome-extension://')) location.replace('/app/')
else {
  const shell = await connect()
  const chrome = bridge(shell)
  Object.defineProperty(window, 'chrome', { value: chrome, configurable: true })
  globalThis.orbitPanelConfig = shell.config
  // The extension's full-page editors open in a tab of their own.
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href="autofill-profile.html"], a[href="autopilot.html"]')
    if (link) { event.preventDefault(); void chrome.tabs.create({ url: 'orbit:' + link.getAttribute('href') }) }
  }, true)
  try {
    await import('./written-review.js')
    await import('./popup.js')
    await import('./workspace-panel.js')
    shell.port.postMessage({ state: 'shown' })
  } catch (error) {
    console.error(error)
    shell.port.postMessage({ state: 'failed' })
  }
}
