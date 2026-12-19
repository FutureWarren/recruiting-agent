import { session, setSession } from './api.js';

const endpoint = '/api/workspace/browser-session';
// Tabs exchange a change notification only. The shared credential stays in an HttpOnly cookie.
const changeKey = 'orbit.web.browser-session.change';
function locked(fn) {
  return navigator.locks ? navigator.locks.request('orbit-workspace-session', fn) : fn();
}
async function request(method, token, mode) {
  const headers = { Accept: 'application/json', 'X-Orbit-Workspace': 'session' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (mode) headers['Content-Type'] = 'application/json';
  const response = await fetch(endpoint, { method, headers, credentials: 'same-origin', redirect: 'error',
    cache: 'no-store', signal:AbortSignal.timeout(20000), body: mode ? JSON.stringify({ mode }) : undefined });
  if (!response.ok) {
    const error = Error('Orbit could not confirm your browser session. Please try again.');
    error.status = response.status;
    throw error;
  }
  const data=await response.json();
  if(method!=='DELETE' && (!data || !Object.hasOwn(data,'token')))throw Error('Orbit could not verify this session. Try again.');
  return data;
}
const notify = () => localStorage.setItem(changeKey, crypto.randomUUID());
export const browserSessionVersion = () => localStorage.getItem(changeKey);
export function observeBrowserSession(callback) {
  window.addEventListener('storage', event => { if (event.key === changeKey) callback(); });
}
export function restoreBrowserSession(explicitSignIn) {
  return locked(async () => {
    const tab = session();
    if (explicitSignIn && tab) {
      await request('POST', tab, 'sign-in');
      notify();
      return;
    }
    let { token } = await request('GET');
    // A tab signed in before this feature can establish the first shared session.
    // After sign-out, a previously open tab must never reinstate its cached credential.
    if (!token && tab && !localStorage.getItem(changeKey)) {
      try {
        ({ token } = await request('POST', tab, 'adopt'));
        notify();
      } catch (error) { if (error.status !== 401) throw error; }
    }
    setSession(token || '');
  });
}
export function renewBrowserSession(token) {
  return locked(async () => {
    await request('POST', token, 'renew');
    setSession(token);
  });
}
export function endBrowserSession(owner, version) {
  return locked(async () => {
    if (browserSessionVersion() !== version) throw Error('The active Orbit account has changed.');
    const { token } = await request('GET');
    if (token) {
      const claims = JSON.parse(atob(token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));
      if (claims.sub !== owner) throw Error('The active Orbit account has changed.');
    }
    await request('DELETE', token);
    notify();
  });
}
