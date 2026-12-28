// The person's own Workday login, for Workday sites' sign-in step. Saved only
// when the person enters it, kept in this browser's local extension storage
// (never synced, never sent to Orbit's server) and typed only into a Workday
// site's own sign-in or Create Account form. Each employer's Workday site
// keeps its own accounts; most people use the same email and password on all.
// The password is stored encrypted (AES-GCM). Its key is made in this browser
// and cannot be read out of it.
export const WORKDAY_LOGIN_KEY = 'orbitWorkdayLoginV1'
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/

export const workdaySite = url => {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && /(?:^|\.)(?:myworkdayjobs|myworkday|myworkdaysite)\.com$/i.test(hostname)
  } catch { return false }
}

export function validateWorkdayLogin(value) {
  const email = typeof value?.email === 'string' ? value.email.trim() : ''
  const password = typeof value?.password === 'string' ? value.password : ''
  if (!EMAIL.test(email) || email.length > 254) throw new Error('Enter the email address you use on Workday sites.')
  if (password.length < 8 || password.length > 128) throw new Error('Enter your Workday password (8 to 128 characters).')
  return { email, password, create: value?.create === true }
}

const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
async function browserKey(create) {
  const opening = indexedDB.open('orbit-workday-login', 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore('keys')
  const db = await done(opening), keys = mode => db.transaction('keys', mode).objectStore('keys')
  try {
    const saved = await done(keys('readonly').get('login'))
    if (saved || !create) return saved
    const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    // Another Orbit page may have made one meanwhile: the first stays.
    return await done(keys('readwrite').add(made, 'login')).then(() => made, () => done(keys('readonly').get('login')))
  } finally { db.close() }
}
const text = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const bytes = value => Uint8Array.from(atob(value), character => character.charCodeAt(0))

export async function readWorkdayLogin(storage, keyFor = browserKey) {
  const saved = (await storage.get(WORKDAY_LOGIN_KEY))?.[WORKDAY_LOGIN_KEY]
  if (!saved) return null
  try {
    // Orbit 0.11.6 and earlier kept it readable: encrypted the first time it is read.
    if (typeof saved.password === 'string') {
      const login = validateWorkdayLogin(saved)
      await saveWorkdayLogin(storage, login, keyFor).catch(() => {})
      return login
    }
    const password = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(saved.iv) }, await keyFor(false), bytes(saved.sealed))
    return validateWorkdayLogin({ ...saved, password: new TextDecoder().decode(password) })
  } catch { return null }
}
export async function saveWorkdayLogin(storage, value, keyFor = browserKey) {
  const { email, password, create } = validateWorkdayLogin(value), iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(true), new TextEncoder().encode(password))
  await storage.set({ [WORKDAY_LOGIN_KEY]: { email, create, iv: text(iv), sealed: text(sealed) } })
}
export const removeWorkdayLogin = storage => storage.remove(WORKDAY_LOGIN_KEY)
