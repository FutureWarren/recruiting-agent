import { AUTOFILL_PROFILE_KEY } from './autofill-profile-state.mjs'
import { draftAvailability, draftFromNotes } from './written-draft.mjs'

const $ = id => document.getElementById('written-' + id)
let review = null
let availability = 'unavailable'
let generation = null
let inserting = false
let drafts = new Map()
const CUSTOM = 'custom'
const customSelected = () => !$('custom').hidden
const draftKey = () => customSelected() ? CUSTOM : $('question').value
const detectedQuestion = () => review?.summary?.reviewQuestions?.find(q => q.ref === $('question').value)
const questionText = () => customSelected() ? $('prompt').value.trim() : detectedQuestion()?.label

function controls() {
  $('insert').disabled = customSelected() || !detectedQuestion() || !$('answer').value.trim() || !!generation || inserting
  $('copy').disabled = !customSelected() || !$('answer').value.trim() || !!generation
  $('prompt').disabled = !!generation
  $('other').disabled = inserting
  $('draft').disabled = availability === 'unavailable' || !questionText() || !$('notes').value.trim() ||
    !!generation || inserting || !!$('answer').value.trim()
  $('question').disabled = inserting
  $('answer').disabled = !!generation || inserting
  $('notes').disabled = !!generation || inserting
}

function stopDraft() {
  generation?.abort()
  generation = null
}

function selectQuestion() {
  stopDraft()
  const custom = $('question').value === CUSTOM
  $('close').hidden = !custom
  $('custom').hidden = !custom
  $('insert').hidden = custom
  $('copy').hidden = !custom
  $('other').hidden = custom
  $('answer').value = drafts.get(draftKey()) || ''
  $('status').textContent = availability === 'unavailable' ? 'On-device AI is unavailable. You can write your answer here.' : ''
  controls()
}

let sourceRevision = 0
async function initializeDraftTools() {
  const revision = ++sourceRevision
  availability = 'unavailable'
  controls()
  const [stored, state] = await Promise.all([
    chrome.storage.local.get(AUTOFILL_PROFILE_KEY).catch(() => ({})),
    draftAvailability(globalThis.LanguageModel)
  ])
  if (revision !== sourceRevision) return
  const notes = stored[AUTOFILL_PROFILE_KEY]?.applicationNotes
  if (typeof notes === 'string' && !$('notes').value) $('notes').value = notes.slice(0, 3000)
  availability = state
  $('draft').textContent = state === 'downloadable' ? 'Download Chrome’s AI model and draft' : 'Draft on this device'
  $('status').textContent = state === 'unavailable' ? 'On-device AI is unavailable. You can write your answer here.' : ''
  controls()
}

document.addEventListener('orbit-fill-review', event => {
  stopDraft()
  sourceRevision++
  review = event.detail
  drafts.clear()
  inserting = false
  const questions = review?.summary?.questionsDocumentId ? review.summary.reviewQuestions || [] : []
  $('question').replaceChildren()
  $('notes').value = ''
  $('answer').value = ''
  $('prompt').value = ''
  $('other').hidden = false
  $('other').disabled = false
  $('custom').hidden = true
  $('review').hidden = !questions.length
  $('detected').hidden = !questions.length
  if (!questions.length) return
  for (const question of questions) $('question').add(new Option(question.label, question.ref))
  selectQuestion()
  void initializeDraftTools()
})

$('other').addEventListener('click', () => {
  if (!$('question').querySelector('option[value="custom"]')) $('question').add(new Option('My own question', CUSTOM))
  const wasClosed = $('review').hidden
  $('review').hidden = false
  $('detected').hidden = $('question').options.length === 1
  $('question').value = CUSTOM
  selectQuestion()
  $('prompt').focus()
  if (wasClosed) void initializeDraftTools()
})

$('close').addEventListener('click', () => {
  stopDraft()
  const first = [...$('question').options].find(option => option.value !== CUSTOM)
  if (first) {
    $('question').value = first.value
    selectQuestion()
  } else {
    $('review').hidden = true
    $('other').hidden = false
    $('other').focus()
  }
})

$('prompt').addEventListener('input', controls)
$('copy').addEventListener('click', async () => {
  if (!customSelected() || $('copy').disabled) return
  try {
    await navigator.clipboard.writeText($('answer').value)
    $('status').textContent = 'Answer copied. Paste it into the application.'
  } catch {
    $('answer').focus()
    $('answer').select()
    $('status').textContent = 'The answer is selected. Use your keyboard to copy it.'
  }
})

$('question').addEventListener('change', selectQuestion)
$('answer').addEventListener('input', () => { drafts.set(draftKey(), $('answer').value); controls() })
$('notes').addEventListener('input', controls)
$('draft').addEventListener('click', async () => {
  const label = questionText()
  const key = draftKey()
  if (!label || $('draft').disabled) return
  const job = new AbortController()
  generation = job
  $('status').textContent = 'Preparing your draft…'
  controls()
  try {
    const answer = await draftFromNotes(globalThis.LanguageModel, label, $('notes').value, job.signal)
    if (job.signal.aborted) return
    $('answer').value = answer
    drafts.set(key, answer)
    $('status').textContent = 'Review the facts and edit the draft before using it.'
  } catch {
    if (!job.signal.aborted) $('status').textContent = 'Chrome could not generate a draft. You can write your answer below.'
  } finally {
    if (generation === job) { generation = null; controls() }
  }
})

$('insert').addEventListener('click', async () => {
  const selection = review
  const question = detectedQuestion()
  if (customSelected() || !question || $('insert').disabled) return
  inserting = true
  controls()
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'insertReviewedAnswer', tabId: selection.tabId, url: selection.url,
      documentId: selection.summary.questionsDocumentId, ref: question.ref,
      label: question.label, answer: $('answer').value
    })
    if (review !== selection) return
    if (!result?.inserted) throw new Error('Field unavailable')
    $('question').selectedOptions[0]?.remove()
    drafts.delete(question.ref)
    selectQuestion()
    $('status').textContent = 'Answer inserted. Review it on the application.'
  } catch {
    if (review === selection) $('status').textContent = 'Could not insert this answer. Check the field on the application.'
  } finally {
    if (review === selection) { inserting = false; controls() }
  }
})
