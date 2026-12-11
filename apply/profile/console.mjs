import { AUTOFILL_FIELDS, AUTOFILL_FIELD_LABELS, AUTOFILL_FIELD_LIMITS, validateAutofillProfile } from './profile-state.mjs'
import { MAX_LANGUAGES, LANGUAGE_SKILLS, LANGUAGE_LEVELS, LANGUAGE_LEVEL_LABELS, LANGUAGE_SKILL_LABELS, normalizeLanguages } from './languages-store.mjs'

const FORMAT = 'orbit-application-profile', VERSION = 1, DRAFT_KEY = 'orbitApplicationProfileConsoleDraftV1'
const $ = id => document.getElementById(id)
let dirty = false
let draftBaseline = null
const groups = [
  ['contact', 'Name and contact', 'The basics employers often ask for.', ['firstName','middleName','lastName','preferredName','email','phone','phoneExtension']],
  ['location', 'Location', 'Where employers can reach you.', ['addressLine1','addressLine2','city','state','postalCode','country']],
  ['experience', 'Experience and education', 'Use the details as you want them to appear.', ['currentEmployer','currentJobTitle','school','degree','major','graduationYear','gpa','gpaScale']],
  ['links', 'Links and writing notes', 'Add only what you want to reuse.', ['linkedin','github','portfolio','applicationNotes']]
]
const eligibility = ['workAuthorizedUS','needsSponsorship','usCitizenOrPR','citizenship','over18']
const eligibilityLabels = { workAuthorizedUS:'Are you authorized to work in the United States?', needsSponsorship:'Will you now or in the future need visa sponsorship to work in the United States?', usCitizenOrPR:'Are you a U.S. citizen or permanent resident?', citizenship:'Country of citizenship', over18:'Are you 18 or older?' }
const yesNo = new Set(['workAuthorizedUS','needsSponsorship','usCitizenOrPR','over18'])
function node(tag, text, className) { const el = document.createElement(tag); if (text) el.textContent = text; if (className) el.className = className; return el }
function field(key) {
  const label = node('label', eligibilityLabels[key] || AUTOFILL_FIELD_LABELS[key], ['applicationNotes','addressLine1','addressLine2',...yesNo].includes(key) ? 'wide' : '')
  let input
  if (yesNo.has(key)) { input = node('select'); [['','Choose…'],['yes','Yes'],['no','No']].forEach(([value,text]) => input.add(new Option(text,value))) }
  else { input = node(key === 'applicationNotes' ? 'textarea' : 'input'); input.maxLength = AUTOFILL_FIELD_LIMITS[key]; if (key === 'email') input.type='email'; if (['gpa','gpaScale','graduationYear'].includes(key)) input.inputMode='decimal' }
  input.id = 'profile-' + key; input.name = key; input.autocomplete = 'off'; label.append(input); return label
}
for (const [id,title,description,keys] of groups) {
  const section=node('section',null,'card'), heading=node('div',null,'section-title'), info=node('div'), grid=node('div',null,'grid')
  section.id=id; info.append(node('h2',title),node('p',description)); heading.append(info); keys.forEach(key=>grid.append(field(key))); section.append(heading,grid); $('profile-fields').append(section)
}
eligibility.forEach(key=>$('eligibility-fields').append(field(key)))
function addLanguage(value = {}) {
  if ($('languages').children.length >= MAX_LANGUAGES) { status('You can add up to six languages.',true); return }
  const row=node('div',null,'language'), header=node('div',null,'language-header'), remove=node('button','Remove','remove'), grid=node('div',null,'grid')
  header.append(node('strong','Language'),remove); remove.type='button'; remove.addEventListener('click',()=>{ row.remove(); dirty = true; invalidateTransfer() })
  const name=node('label','Language'), input=node('input'); input.className='language-name'; input.maxLength=60; input.value=value.language || ''; input.autocomplete='off'; name.append(input); grid.append(name)
  const fluent=node('label',null,'checkbox'), check=node('input'); check.type='checkbox'; check.className='language-fluent'; check.checked=value.fluent === true; fluent.append(check,document.createTextNode('I am fluent in this language')); grid.append(fluent)
  for (const skill of LANGUAGE_SKILLS) { const label=node('label',LANGUAGE_SKILL_LABELS[skill]), select=node('select'); select.className='skill-'+skill; select.add(new Option('Choose…','')); LANGUAGE_LEVELS.forEach(level=>select.add(new Option(LANGUAGE_LEVEL_LABELS[level],level))); select.value=value[skill] || ''; label.append(select); grid.append(label) }
  row.append(header,grid); $('languages').append(row)
}
function readLanguages() { return normalizeLanguages([...$('languages').children].map(row=>({language:row.querySelector('.language-name').value,fluent:row.querySelector('.language-fluent').checked,...Object.fromEntries(LANGUAGE_SKILLS.map(skill=>[skill,row.querySelector('.skill-'+skill).value]))}))) }
function readDocument() {
  const raw=Object.fromEntries(AUTOFILL_FIELDS.map(key=>[key,$('profile-'+key).value])), normalized=validateAutofillProfile(raw), languages=readLanguages()
  return {format:FORMAT,version:VERSION,profile:Object.fromEntries(Object.entries(normalized).filter(([,v])=>v !== '')),...(languages.length ? {languages} : {})}
}
function loadDocument(doc) {
  if (!doc || doc.format !== FORMAT || doc.version !== VERSION || !doc.profile || typeof doc.profile !== 'object' || Array.isArray(doc.profile)) throw new TypeError('This is not an Orbit application profile file.')
  const profile=validateAutofillProfile(doc.profile), languages=normalizeLanguages(doc.languages)
  for (const key of AUTOFILL_FIELDS) $('profile-'+key).value=profile[key]
  $('languages').replaceChildren(); languages.forEach(addLanguage)
}
window.addEventListener('beforeunload',event=>{ if(dirty) { event.preventDefault(); event.returnValue = '' } })
function invalidateTransfer() { $('orbit-application-profile-transfer').value = '' }
$('profile-form').addEventListener('input',()=>{ dirty = true; invalidateTransfer() })
$('profile-form').addEventListener('change',()=>{ dirty = true; invalidateTransfer() })
function status(message,error=false) { $('status').textContent=message; $('status').dataset.error=String(error) }
$('add-language').addEventListener('click',()=>{ addLanguage(); dirty = true; invalidateTransfer() })
$('use-in-orbit').addEventListener('click',()=>{ try { $('orbit-application-profile-transfer').value=JSON.stringify(readDocument()); status('Ready. In the Orbit extension (version 0.9.1 or newer), choose Import from this page, then review before saving.') } catch(error) { invalidateTransfer(); status(error.message,true) } })
$('profile-form').addEventListener('submit',event=>{ event.preventDefault(); try { const file=new Blob([JSON.stringify(readDocument(),null,2)+'\n'],{type:'application/json'}), url=URL.createObjectURL(file), a=node('a'); a.href=url; a.download='orbit-application-profile.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); status('File downloaded. Import it in Orbit and review your details before saving.') } catch(error) { status(error.message,true) } })
$('save-draft').addEventListener('click',()=>{ try { if (localStorage.getItem(DRAFT_KEY) !== draftBaseline) throw new Error('The saved draft changed in another tab. Reload this page before saving your draft.'); draftBaseline = JSON.stringify(readDocument()); localStorage.setItem(DRAFT_KEY,draftBaseline); dirty = false; status('Draft saved in this browser on this device.') } catch(error) { status(error.message || 'Could not save the draft.',true) } })
$('delete-draft').addEventListener('click',()=>{ try { if (localStorage.getItem(DRAFT_KEY) !== draftBaseline) throw new Error('The saved draft changed in another tab. Reload this page before deleting your draft.'); if (draftBaseline === null) { status('There is no saved draft in this browser.'); return } if (!confirm('Delete the draft saved in this browser and clear this page? A file you downloaded is not affected.')) return; localStorage.removeItem(DRAFT_KEY); draftBaseline = null; $('profile-form').reset(); $('languages').replaceChildren(); invalidateTransfer(); dirty = false; status('Draft deleted from this browser.') } catch(error) { status(error.message || 'Could not delete the draft.',true) } })
$('load-file').addEventListener('click',()=>$('file').click())
$('file').addEventListener('change',async event=>{ const file=event.target.files?.[0]; if(!file)return; try { if(dirty && !confirm('Open this file and replace the details currently shown? Your saved browser draft will not change.')) return; if(file.size>100000)throw new Error('That file is too large. Choose an Orbit profile file.'); const doc=JSON.parse(await file.text()); loadDocument(doc); dirty = true; invalidateTransfer(); status('File opened for review. Your browser draft has not changed.') } catch(error) { status(error.message || 'Could not open the file.',true) } finally { event.target.value='' } })
try { const draft=localStorage.getItem(DRAFT_KEY); draftBaseline=draft; if(draft) { loadDocument(JSON.parse(draft)); status('Your saved browser draft is ready.') } } catch { status('Could not load your browser draft. Your saved draft was not changed.',true) }
