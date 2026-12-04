// Each tab presents its own bearer to the API after reconciling the browser session.
const SESSION_KEY = 'orbit.web.session.v1';
export const session = () => sessionStorage.getItem(SESSION_KEY) || '';
export function setSession(value) {
  if (value) sessionStorage.setItem(SESSION_KEY, value);
  else sessionStorage.removeItem(SESSION_KEY);
}

export async function api(path, { method = 'GET', body, signal, authenticated = true, taskResult, raw = false } = {}) {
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
  const response = await fetch(path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal
  });
  if (authenticated && session() !== before) throw Error('Your account has changed.');
  if (raw && response.ok) return response;
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof json.message === 'string' ? json.message : json.error;
    if (response.status === 401 && authenticated && before && path === '/api/me') {
      setSession('');
      window.dispatchEvent(new Event('orbit:signed-out'));
    }
    const error = Error(detail || 'The request could not be completed (' + response.status + ').');
    error.status = response.status;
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
