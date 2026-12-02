// Only stable, supported posting identifiers permit unattended advancement.
// Unknown or generic routes fail closed, even on a previously authorized host.
export function postingIdentity(value) {
  let url
  try { url = new URL(value) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase(), parts = url.pathname.split('/').filter(Boolean)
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
      const explicitId = position !== index + 1 || /^(?:jr|req|r)-?\d[a-z0-9-]*$/i.test(match?.[1] || '')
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
    if (!/^[a-z0-9_-]+$/i.test(company || '') || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '')) return null
    return `${url.origin}|lever|${company.toLowerCase()}|${id.toLowerCase()}`
  }
  return null
}
