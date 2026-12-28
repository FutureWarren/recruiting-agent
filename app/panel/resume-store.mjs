// The person's resume file, kept in Chrome on this device. Orbit attaches it
// only to an application's resume/CV upload when the person fills that
// application; it is never sent to Orbit and never put in other file fields.
export const RESUME_KEY = 'orbitAutofillResumeV1'
export const RESUME_MAX_BYTES = 3 * 1024 * 1024

export function requiredResumeOpen(summary) {
  return summary.resumeUpload?.required === true && summary.resumeAttached?.confirmed !== true
}

// Reconcile a later site receipt against the same fill, including a site that
// initially displayed the file and then rejected it. Only this field changes.
export function withResumeReceipt(summary, state) {
  const confirmed = state === 'confirmed'
  const counted = (summary.fields || []).includes('resume')
  const result = { ...summary, resumeAttached: { ...summary.resumeAttached, confirmed, failed: state === 'failed', pending: false } }
  if (confirmed !== counted) {
    result.fields = confirmed ? [...(summary.fields || []), 'resume'] : summary.fields.filter(key => key !== 'resume')
    result.filled = Math.max(0, (summary.filled || 0) + (confirmed ? 1 : -1))
  }
  const agent = summary.agent
  if (summary.resumeUpload?.required && ['needsUser', 'ready', 'continue'].includes(agent?.next)) {
    const needs = (agent.needs || []).filter(item => item.why !== 'resume')
    if (!confirmed) needs.unshift({ label: summary.resumeUpload.label || 'Resume/CV', why: 'resume' })
    // A late success may clear a pause. On a multipage form the person can
    // explicitly resume the paused session; a receipt never triggers Next.
    result.agent = { ...agent, needs, next: needs.length ? 'needsUser' : summary.submitOnly ? 'ready' : 'stopped' }
    if (result.agent.next === 'stopped') result.agent.reason = 'manual_page'
  }
  return result
}
const TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}

// A safe display/upload name with a supported extension, or null.
export function resumeFileName(name) {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, '').replace(/\s+/g, ' ').trim()
  const match = base.match(/^(.{1,110}?)\.(pdf|docx?)$/i)
  return match ? `${match[1].trim() || 'Resume'}.${match[2].toLowerCase()}` : null
}

export function resumeType(name) {
  const extension = String(name || '').split('.').pop().toLowerCase()
  return Object.hasOwn(TYPES, extension) ? TYPES[extension] : null
}

// Reads a File from the panel's file picker into the stored shape.
export async function encodeResume(file, { now = () => Date.now() } = {}) {
  const name = resumeFileName(file?.name)
  if (!name) throw new Error('Choose a PDF or Word resume (.pdf, .doc or .docx).')
  if (!Number.isSafeInteger(file.size) || file.size <= 0) throw new Error('That file is empty.')
  if (file.size > RESUME_MAX_BYTES) throw new Error('Resumes up to 3 MB are supported. Save a smaller PDF and try again.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return { version: 1, name, type: resumeType(name), size: bytes.length, data: btoa(binary), savedAt: now() }
}

// What a page fill may use, or null if nothing valid is saved.
export function storedResume(value) {
  if (!value || value.version !== 1 || typeof value.data !== 'string' || !value.data) return null
  const name = resumeFileName(value.name)
  if (!name || value.type !== resumeType(name) || !Number.isSafeInteger(value.size) || value.size <= 0 || value.size > RESUME_MAX_BYTES) return null
  if (value.data.length > Math.ceil(RESUME_MAX_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) return null
  return { name, type: value.type, size: value.size, data: value.data }
}

// ---- Several resumes (a banking and a tech version, say) ----
// Each file has its own key; a small index names them and says which one
// Orbit attaches. Chrome keeps extension storage to about 10 MB, so the files
// together stay under 6 MB (base64 makes them a third larger).
export const RESUMES_KEY = 'orbitAutofillResumesV2'
export const RESUME_FILE_PREFIX = 'orbitAutofillResumeFile:'
export const MAX_RESUMES = 4
export const RESUMES_MAX_TOTAL_BYTES = 6 * 1024 * 1024
const LEGACY_ID = 'legacy'
const validId = id => typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id)

function metadata(item) {
  if (!item || !validId(item.id)) return null
  const name = resumeFileName(item.name)
  if (!name || item.type !== resumeType(name) || !Number.isSafeInteger(item.size) || item.size <= 0 || item.size > RESUME_MAX_BYTES) return null
  return { id: item.id, name, type: item.type, size: item.size, savedAt: Number.isSafeInteger(item.savedAt) ? item.savedAt : 0 }
}

export function createResumeStore(storage, { randomId = () => crypto.randomUUID() } = {}) {
  // The index, moving a single resume saved by an earlier version into it.
  async function index() {
    const saved = (await storage.get(RESUMES_KEY))[RESUMES_KEY]
    if (saved && saved.version === 2 && Array.isArray(saved.items)) {
      const items = saved.items.map(metadata).filter(Boolean).slice(0, MAX_RESUMES)
      const selected = items.some(item => item.id === saved.selected) ? saved.selected : items[0]?.id || null
      return { version: 2, selected, items }
    }
    const legacy = (await storage.get(RESUME_KEY))[RESUME_KEY]
    const resume = storedResume(legacy)
    if (!resume) return { version: 2, selected: null, items: [] }
    const moved = { version: 2, selected: LEGACY_ID, items: [{ id: LEGACY_ID, name: resume.name, type: resume.type, size: resume.size, savedAt: Number.isSafeInteger(legacy.savedAt) ? legacy.savedAt : 0 }] }
    await storage.set({ [RESUME_FILE_PREFIX + LEGACY_ID]: legacy, [RESUMES_KEY]: moved })
    await storage.remove(RESUME_KEY)
    return moved
  }
  async function file(id) {
    if (!validId(id)) return null
    return storedResume((await storage.get(RESUME_FILE_PREFIX + id))[RESUME_FILE_PREFIX + id])
  }
  return {
    // Names and sizes only, never file contents.
    list: index,
    // A file from encodeResume(); it becomes the one Orbit attaches.
    async add(encoded) {
      const resume = storedResume(encoded)
      if (!resume) throw new Error('Choose a PDF or Word resume (.pdf, .doc or .docx).')
      const current = await index()
      if (current.items.length >= MAX_RESUMES) throw new Error(`Up to ${MAX_RESUMES} resumes can be saved. Remove one first.`)
      if (current.items.reduce((sum, item) => sum + item.size, 0) + resume.size > RESUMES_MAX_TOTAL_BYTES) throw new Error('Your saved resumes would pass 6 MB together. Remove one or save a smaller PDF.')
      const id = randomId()
      if (!validId(id)) throw new Error('Could not save that file.')
      const item = { id, name: resume.name, type: resume.type, size: resume.size, savedAt: Number.isSafeInteger(encoded.savedAt) ? encoded.savedAt : Date.now() }
      const next = { version: 2, selected: id, items: [...current.items, item] }
      await storage.set({ [RESUME_FILE_PREFIX + id]: encoded, [RESUMES_KEY]: next })
      return next
    },
    async select(id) {
      const current = await index()
      if (!current.items.some(item => item.id === id)) throw new Error('That resume is no longer saved.')
      const next = { ...current, selected: id }
      await storage.set({ [RESUMES_KEY]: next })
      return next
    },
    async remove(id) {
      const current = await index()
      const items = current.items.filter(item => item.id !== id)
      const next = { version: 2, selected: items.some(item => item.id === current.selected) ? current.selected : items[0]?.id || null, items }
      await storage.set({ [RESUMES_KEY]: next })
      await storage.remove(RESUME_FILE_PREFIX + id)
      return next
    },
    // The resume Orbit attaches, with its contents, or null.
    async selected() {
      const current = await index()
      return current.selected ? file(current.selected) : null
    }
  }
}

// The resume a fill attaches: the one the person chose, or null.
export async function readResume(storage) {
  return createResumeStore(storage).selected()
}
