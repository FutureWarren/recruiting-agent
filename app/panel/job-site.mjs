// Whether the active tab looks like a job application, so the panel can offer
// Fill where it helps and stay quiet elsewhere (and never ask for a site
// permission on a page that is plainly not a job application).
//
//   none   — no web page (new tab, chrome:// pages, the Web Store, files)
//   ats    — a known applicant tracking system (Workday, Greenhouse, Lever, …)
//   career — an employer careers site or a job page (by its address)
//   other  — any other website; the person can still choose to fill it
//
// Only the address is read. Nothing is sent anywhere.

const ATS = [
  ['workday', /(^|\.)myworkdayjobs\.com$|(^|\.)myworkdaysite\.com$|(^|\.)myworkday\.com$/],
  ['greenhouse', /(^|\.)greenhouse\.io$/],
  ['lever', /(^|\.)lever\.co$/],
  ['ashby', /(^|\.)ashbyhq\.com$/],
  ['smartrecruiters', /(^|\.)smartrecruiters\.com$/],
  ['icims', /(^|\.)icims\.com$/],
  ['workable', /(^|\.)workable\.com$/],
  ['jobvite', /(^|\.)jobvite\.com$/],
  ['taleo', /(^|\.)taleo\.net$/],
  ['successfactors', /(^|\.)successfactors\.(com|eu)$|(^|\.)sapsf\.(com|eu)$/],
  ['oracle', /(^|\.)oraclecloud\.com$/],
  ['bamboohr', /(^|\.)bamboohr\.com$/],
  ['breezy', /(^|\.)breezy\.hr$/],
  ['jazzhr', /(^|\.)applytojob\.com$/],
  ['recruitee', /(^|\.)recruitee\.com$/],
  ['teamtailor', /(^|\.)teamtailor\.com$/],
  ['personio', /(^|\.)jobs\.personio\.(de|com)$/],
  ['rippling', /^ats\.rippling\.com$/],
  ['dover', /(^|\.)dover\.com$/],
  ['wellfound', /(^|\.)wellfound\.com$/],
  ['handshake', /(^|\.)joinhandshake\.com$/],
  ['eightfold', /(^|\.)eightfold\.ai$/],
  ['phenom', /(^|\.)phenompeople\.com$/],
  ['avature', /(^|\.)avature\.net$/],
  ['oleeo', /(^|\.)tal\.net$/],
  ['brassring', /(^|\.)brassring\.com$/],
  ['yello', /(^|\.)yello\.co$/],
  ['ukg', /(^|\.)ultipro\.com$|(^|\.)ukg\.net$/],
  ['adp', /^workforcenow\.adp\.com$|^recruiting\.adp\.com$/],
  ['paylocity', /^recruiting\.paylocity\.com$/],
  ['paycom', /(^|\.)paycomonline\.net$/]
]
// The same systems on an employer's own domain, known by the address they use
// there: Avature's /en_US/careers/Register, BrassRing's /TGnewUI/Search/Home.
const ATS_PATH = [
  ['avature', /^\/[a-z]{2}_[A-Z]{2}\/[\w-]*(?:careers?|jobs?|campus|students?|recruit)[\w-]*\/(?:JobDetail|SearchJobs|Register|Login|ApplicationMethods|ApplicationForm)(?:\/|$)/],
  ['brassring', /^\/tgnewui(?:\/|$)/i]
]
// Hosts such as careers.example.com, jobs.example.com, metacareers.com or example.jobs.
const CAREER_HOST = /(^|\.)(careers?|jobs?|apply|recruiting|recruitment|talent|hiring)\.|careers|\.jobs$/
// Paths such as /careers, /jobs/123, /job-listing, /apply, /positions/…
const CAREER_PATH = /(^|[/_.-])(careers?|jobs?|job-?(listing|posting|details?|search)|vacanc(y|ies)|positions?|openings?|opportunit(y|ies)|requisitions?|apply|application|applications|recruit(ing|ment)?|talent|hiring|join-?us|work-?with-?us|viewjob|employment)([/_.-]|$)/

export function classifyPage(value) {
  let url
  try { url = new URL(value) } catch { return { kind: 'none', host: '' } }
  if (!['https:', 'http:'].includes(url.protocol)) return { kind: 'none', host: '' }
  const host = url.hostname.toLowerCase()
  if (host === 'chromewebstore.google.com' || host === 'chrome.google.com') return { kind: 'none', host }
  for (const [provider, pattern] of ATS) if (pattern.test(host)) return { kind: 'ats', provider, host }
  for (const [provider, pattern] of ATS_PATH) if (pattern.test(url.pathname)) return { kind: 'ats', provider, host }
  let path = url.pathname.toLowerCase()
  try { path = decodeURIComponent(path) } catch { /* Keep the encoded path. */ }
  if (CAREER_HOST.test(host) || CAREER_PATH.test(path) || /[?&](gh_jid|jobid|job_id|jid|lever-source|ashby_jid)=/i.test(url.search)) return { kind: 'career', host }
  return { kind: 'other', host }
}

// What the panel says about the current page, and what it offers.
export function pageGuidance(page) {
  if (page.kind === 'none') return { canFill: false, canSave: false, hint: 'Open a job application to autofill it.' }
  if (page.kind === 'other') return { canFill: false, canSave: false, hint: 'This doesn’t look like a job application.' }
  return { canFill: true, canSave: true, hint: '' }
}
