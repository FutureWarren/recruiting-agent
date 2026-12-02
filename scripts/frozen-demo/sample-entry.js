import { sampleTask, welcome } from './welcome.js';
import { el, link } from './ui.js';

const workspace = 'https://web-first-preview-staging.up.railway.app/app/';
const root = document.getElementById('workspace');
const guestEntries = new Set(['home', 'auto-apply', 'jobs', 'outreach', 'cold-email', 'setup/auto-apply', 'setup/outreach']);

function render() {
  if (location.hash === '#preview') history.replaceState(null, '', '/app/#preview/start');
  const route = location.hash.slice(1) || 'home';
  if (guestEntries.has(route)) {
    const login = link('Log in to the test workspace', workspace + location.hash, 'primary');
    root.replaceChildren(welcome(el('div', { class: 'login-actions' }, login), route));
    document.title = 'Log in · Orbit';
  } else if (route.startsWith('preview/')) {
    root.replaceChildren(sampleTask(false));
    document.title = 'Sample task · Orbit';
  } else {
    location.replace(workspace + location.hash);
    return;
  }
  document.getElementById('content').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  document.getElementById('content').focus();
});
window.addEventListener('hashchange', render);
render();
