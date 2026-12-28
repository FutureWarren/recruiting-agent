const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9][a-z0-9_.-]{0,79}$/i
const decode = value => { try { return decodeURIComponent(value || '') } catch { return '' } }

// Which job an address is about, on more sites than Autopilot may advance.
// Used only to remember where that job is, never as permission to act.
export function jobKey(value) {
  const posting = postingIdentity(value)
  if (posting) return posting
  let url
  try { url = new URL(value) } catch { return null }
  if (url.protocol !== 'https:') return null
  const ids = [...url.searchParams].filter(([name]) => /^(?:jobid|folderid|pid)$/i.test(name)).map(([, id]) => id)
  const path = /\/opp\/(\d+)(?:-|\/|$)/i.exec(url.pathname) || /\/(?:JobDetail|FolderDetail)\/(?:[^/]+\/)?(\d+)\/?$/i.exec(url.pathname) ||
    /(?:^|\.)yello\.co$/i.test(url.hostname) && /\/(?:jobs|requisitions)\/([\w-]{8,})(?:\/|$)/.exec(url.pathname)
  if (path) ids.push(path[1])
  return ids.length && new Set(ids).size === 1 && /^[\w-]{3,64}$/.test(ids[0]) ? url.origin + '|job|' + ids[0] : null
}

// Only stable, supported posting identifiers permit unattended advancement.
// Unknown or generic routes fail closed, even on a previously authorized host.
export function postingIdentity(value) {
  let url
  try { url = new URL(value) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase(), parts = url.pathname.split('/').filter(Boolean)
  // Employer-hosted event application; only the selected posting and its /apply route.
  if (host === 'www.optiver.com' || host === 'optiver.com') {
    const match = /^\/join-us\/jobs\/events\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/apply)?\/?$/i.exec(url.pathname)
    if (!match || url.port) return null
    return `${url.origin}|optiver|optiver|events/${match[1]}/${match[2]}`
  }
  if (/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(host)) {
    const index = parts.findIndex(part => part.toLowerCase() === 'job')
    const board = index > 0 ? parts[index - 1] : ''
    const requisition = /^.+_((?=[a-z0-9-]*\d)[a-z0-9]+(?:-[a-z0-9]+)*)$/i
    // Workday uses both /job/<location>/<posting> and /job/<posting>
    // when resuming. Accept only one unambiguous posting followed by the
    // end of the URL path or the application's own /apply route.
    const candidates = [index + 1, index + 2].filter(position => {
      const next = parts[position + 1]
      const match = requisition.exec(parts[position] || '')
      // In the locationless resume route, a bare numeric suffix may be part
      // of the title (for example, a year), so require a requisition marker.
      const explicitId = position !== index + 1 || /^(?:jr|req|r)-?\d[a-z0-9-]*$/i.test(match?.[1] || '') || /_(?:jr|req|r)_\d[a-z0-9-]*$/i.test(parts[position])
      return match && explicitId && (!next || next.toLowerCase() === 'apply')
    })
    if (index < 1 || !board || candidates.length !== 1) return null
    const match = requisition.exec(parts[candidates[0]])
    return `${url.origin}|workday|${board.toLowerCase()}|${match[1].toLowerCase()}`
  }
  if (/^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$/.test(host)) {
    const jobIndex = parts.findIndex(part => part.toLowerCase() === 'jobs')
    const board = jobIndex > 0 ? parts[jobIndex - 1] : url.searchParams.get('for') || (parts[0] !== 'embed' ? parts[0] : '')
    const id = jobIndex >= 0 ? parts[jobIndex + 1] : url.searchParams.get('gh_jid') || url.searchParams.get('token')
    if (!/^[a-z0-9_-]+$/i.test(board || '') || !/^\d+$/.test(id || '')) return null
    if (url.searchParams.getAll('gh_jid').some(value => value !== id) || url.searchParams.getAll('for').some(value => value.toLowerCase() !== board.toLowerCase())) return null
    return `${url.origin}|greenhouse|${board.toLowerCase()}|${id}`
  }
  if (/^jobs(?:\.eu)?\.lever\.co$/.test(host)) {
    const [company, id] = parts
    if (!/^[a-z0-9_-]+$/i.test(company || '') || !UUID.test(id || '')) return null
    return `${url.origin}|lever|${company.toLowerCase()}|${id.toLowerCase()}`
  }
  // Ashby: /<organization>/<posting uuid>[/application]
  if (host === 'jobs.ashbyhq.com') {
    const [organization, id, rest] = parts
    if (!SLUG.test(decode(organization)) || !UUID.test(id || '') || parts.length > 3 || rest && rest.toLowerCase() !== 'application') return null
    return `${url.origin}|ashby|${decode(organization).toLowerCase()}|${id.toLowerCase()}`
  }
  // SmartRecruiters: the posting /<Company>/<number>-<title>, and the
  // application it opens, /oneclick-ui/company/<Company>/publication/<uuid>.
  // The two carry different identifiers; Autopilot links them only after its
  // own Apply click on the posting (see applicationScopeAfterApply).
  if (host === 'jobs.smartrecruiters.com') {
    if (parts[0]?.toLowerCase() === 'oneclick-ui') {
      const [, companyWord, company, publication, id] = parts
      if (companyWord?.toLowerCase() !== 'company' || publication?.toLowerCase() !== 'publication' || !SLUG.test(company || '') || !UUID.test(id || '')) return null
      return `${url.origin}|smartrecruiters|${company.toLowerCase()}|${id.toLowerCase()}`
    }
    const [company, posting] = parts
    const id = /^(\d{6,})(?:-[\w-]*)?$/.exec(posting || '')?.[1]
    if (!SLUG.test(company || '') || !id || parts.length > 2) return null
    return `${url.origin}|smartrecruiters|${company.toLowerCase()}|${id}`
  }
  // iCIMS: careers-<company>.icims.com/jobs/<number>/... for the posting and every application step.
  if (/^(?:careers-)?[a-z0-9-]+\.icims\.com$/.test(host)) {
    const index = parts.findIndex(part => part.toLowerCase() === 'jobs')
    const id = index >= 0 && /^\d+$/.test(parts[index + 1] || '') ? parts[index + 1] : ''
    if (!id) return null
    return `${url.origin}|icims|${host.split('.')[0].replace(/^careers-/, '')}|${id}`
  }
  // Oracle Recruiting Cloud: /hcmUI/CandidateExperience/<lang>/sites/<site>/job/<number>[/apply/...],
  // or the same job shown over a search, .../jobs/preview/<number>
  if (/(^|\.)oraclecloud\.com$/.test(host)) {
    const lower = parts.map(part => part.toLowerCase())
    const sites = lower.indexOf('sites'), job = lower.indexOf('job')
    const site = sites >= 0 ? parts[sites + 1] : ''
    const number = job > sites ? parts[job + 1] : lower[sites + 2] === 'jobs' && lower[sites + 3] === 'preview' ? parts[sites + 4] : ''
    const id = /^\d+$/.test(number || '') ? number : ''
    if (lower[0] !== 'hcmui' || !SLUG.test(site || '') || !id) return null
    return `${url.origin}|oracle|${site.toLowerCase()}|${id}`
  }
  // Taleo: /careersection/<section>/jobdetail.ftl?job=<id> and jobapply.ftl?job=<id>
  if (/(^|\.)taleo\.net$/.test(host)) {
    const lower = parts.map(part => part.toLowerCase())
    const section = lower[0] === 'careersection' ? parts[1] : ''
    const id = url.searchParams.get('job') || url.searchParams.get('requisition') || ''
    if (!SLUG.test(section || '') || !/^\w{1,40}$/.test(id) || url.searchParams.getAll('job').length > 1) return null
    return `${url.origin}|taleo|${section.toLowerCase()}|${id.toLowerCase()}`
  }
  // SAP SuccessFactors: /career?company=<company>&career_job_req_id=<id> (posting and application).
  if (/(^|\.)successfactors\.(?:com|eu)$|(^|\.)sapsf\.(?:com|eu)$/.test(host)) {
    const company = url.searchParams.get('company') || ''
    const id = url.searchParams.get('career_job_req_id') || ''
    if (!SLUG.test(company) || !/^\d+$/.test(id) || url.searchParams.getAll('career_job_req_id').length > 1) return null
    return `${url.origin}|successfactors|${company.toLowerCase()}|${id}`
  }
  return null
}

// The applicant tracking system a posting identity belongs to.
export const postingProvider = scope => typeof scope === 'string' ? scope.split('|')[1] || '' : ''

// After Orbit clicks a posting's own Apply button, the application may live at
// an address with a different identifier (SmartRecruiters). It stays the same
// application only on the same site, provider and company.
export function applicationScopeAfterApply(postingScope, url) {
  const next = postingIdentity(url)
  if (!next || !postingScope) return null
  if (next === postingScope) return next
  const [origin, provider, company] = postingScope.split('|')
  if (provider === 'optiver') return null
  const [nextOrigin, nextProvider, nextCompany] = next.split('|')
  return origin === nextOrigin && provider === nextProvider && company === nextCompany ? next : null
}

// The fragment belongs to Orbit's own Autopilot UI; no other page or iframe may call it.
export function isAutopilotPageSender(sender, extensionId, pageUrl) {
  if (sender?.id !== extensionId || sender.frameId !== 0 || typeof sender.url !== 'string') return false
  try { const url = new URL(sender.url); url.hash = ''; return url.href === pageUrl } catch { return false }
}
