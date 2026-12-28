// Each tab presents its own bearer to the API after reconciling the browser session.
const SESSION_KEY = 'orbit.web.session.v1';
export const session = () => sessionStorage.getItem(SESSION_KEY) || '';
export function setSession(value) {
  if (value) sessionStorage.setItem(SESSION_KEY, value);
  else sessionStorage.removeItem(SESSION_KEY);
}

export async function api(path, { method = 'GET', body, signal, authenticated = true, taskResult } = {}) {
  if (!path.startsWith('/api/') || new URL(path, location.origin).origin !== location.origin) {
    throw Error('Invalid Orbit API address.');
  }
  const before = session();
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (authenticated && before) headers.Authorization = 'Bearer ' + before;
  if (taskResult) {
    headers['X-Orbit-Workspace-Task'] = taskResult.taskId;
    headers['X-Orbit-Workspace-Profile'] = encodeURIComponent(taskResult.profileUrl);
  }
  const read=method==='GET';
  const deadline=AbortSignal.timeout(read?20000:120000);
  const requestSignal=signal?AbortSignal.any([signal,deadline]):deadline;
  const unknown='Check the latest status before trying again. Orbit did not receive confirmation.';
  let response,json;
  try {
    response=await fetch(path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal:requestSignal
    });
    if(response.status===204)json={};
    else json=await response.json();
  } catch (cause) {
    if(signal?.aborted)throw cause;
    if(response && !response.ok)json={};
    else {
      const reason=deadline.aborted?'The request timed out.':!navigator.onLine?'You’re offline.':
        response?'Orbit returned an unreadable response.':'Could not reach Orbit.';
      throw Error(reason+' '+(read?'Check your connection and try again.':unknown),{cause});
    }
  }
  if (authenticated && session() !== before) throw Error('Your account has changed.');
  if(response.ok && (!json || typeof json!=='object'))throw Error(read?'Orbit returned an incomplete response. Try again.':unknown);
  if (!response.ok) {
    const detail = typeof json?.message === 'string' ? json.message : typeof json?.error==='string'?json.error:'';
    if(response.status===401 && authenticated && before && path.startsWith('/api/workspace/')){
      window.dispatchEvent(new Event('orbit:verify-session'));
    }
    if (response.status === 401 && authenticated && before && path === '/api/me') {
      setSession('');
      window.dispatchEvent(new Event('orbit:signed-out'));
    }
    const fallback={401:'Your session needs attention. Sign in again.',402:'Check your available credits.',
      429:'Too many requests. Wait a moment before trying again.'}[response.status] ||
      (response.status>=500?'Orbit is temporarily unavailable. '+(read?'Try again in a moment.':unknown):'The request could not be completed ('+response.status+').');
    // Two server messages are written for programs. Everything else explains itself.
    const technical=json?.code==='signin_required' || detail.startsWith('rate limit exceeded');
    const error=Error(technical?fallback:detail || fallback);
    error.status = response.status;
    if(typeof json?.code==='string')error.code=json.code;
    if(response.status===429)error.retryAfter=Number(response.headers.get('Retry-After'))||20;
    throw error;
  }
  return json;
}

// One irreversible operation per task/person. The same result on another tab or
// device derives the same UUID for the tracker and Gmail idempotency ledgers.
export async function resultKey(kind, taskId, profileUrl) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([kind, taskId, profileUrl])));
  const bytes = new Uint8Array(digest, 0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
}
