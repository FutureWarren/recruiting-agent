import { api } from './api.js';
import { announce, el, input } from './ui.js';

const keyFor = (ctx, product) => 'orbit.web.first-run.' + ctx.owner + '.' + product;

// Short intake answers follow the account on this browser. The application email stays tab-scoped.
export function readFirstRun(ctx, product) {
  const key = keyFor(ctx, product);
  try { return JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(key)) || {}; }
  catch { return {}; }
}
export function writeFirstRun(ctx, product, draft) {
  const key = keyFor(ctx, product);
  localStorage.setItem(key, JSON.stringify(draft));
  sessionStorage.removeItem(key);
}
export function readApplicationContact(ctx) {
  return sessionStorage.getItem(keyFor(ctx, 'auto-apply') + '.contact');
}
export function rememberApplicationContact(ctx, value) {
  sessionStorage.setItem(keyFor(ctx, 'auto-apply') + '.contact', value);
}
export function clearFirstRun(ctx, product) {
  const key = keyFor(ctx, product);
  localStorage.removeItem(key);
  localStorage.removeItem(key + '.deferred');
  sessionStorage.removeItem(key);
  sessionStorage.removeItem(key + '.contact');
  sessionStorage.removeItem(key + '.deferred');
}
export function resumeFirstRun(ctx, product) {
  localStorage.removeItem(keyFor(ctx, product) + '.deferred');
}
export function isFirstRunDeferred(ctx, product) {
  return localStorage.getItem(keyFor(ctx, product) + '.deferred') === '1';
}
export function deferFirstRun(ctx, product) {
  localStorage.setItem(keyFor(ctx, product) + '.deferred', '1');
}
export function leaveFirstRun(ctx, product, { keepDraft = false, destination = '#' + product } = {}) {
  if (ctx.signal.aborted) return;
  if (!keepDraft) clearFirstRun(ctx, product);
  deferFirstRun(ctx, product);
  location.hash = destination;
}
export async function saveFirstRunProfile(ctx, values, expectedProfile = ctx.profile, product) {
  // Earlier workspace APIs reject fields they don't recognize.
  const body = { ...values, expectedProfile };
  if (product && ctx.firstRunEligibleByProduct) body.onboardingProduct = product;
  const result = await api('/api/workspace/profile', {
    method: 'PUT', signal: ctx.signal, body
  });
  if (!ctx.signal.aborted) {
    Object.assign(ctx.profile, result.profile);
    ctx.profileSaved?.(result);
  }
  return result.profile;
}

// The application contact is used on employer forms. Account identity comes from the sign-in provider.
export function applicationContact(ctx, required) {
  const stored = ctx.applicationEmail || '';
  const provider = ctx.account.email || '';
  const email = input(stored || provider, {
    type: 'email', autocomplete: 'email', maxlength: 320, pattern: '[^@\\s]+@[^@\\s]+\\.[^@\\s]+', required,
    readonly: !ctx.supportsApplicationEmail
  });
  function emailValues() {
    const value = email.value.trim();
    const applicationEmail = value === provider && !stored ? '' : value;
    if (!ctx.supportsApplicationEmail) return {};
    return applicationEmail === stored ? { expectedApplicationEmail: stored } : { applicationEmail, expectedApplicationEmail: stored };
  }
  return { email, emailValues };
}

export function firstRunStep({ product, step, total, title, description, content = [],
  nextLabel = 'Continue', onNext, onBack, onSkip, skipLabel = 'Skip for now' }) {
  const submit = el('button', { type: 'submit', class: 'primary' }, nextLabel);
  const back = onBack ? el('button', { type: 'button', class: 'secondary', onclick: onBack }, 'Back') : null;
  const skip = onSkip ? el('button', { type: 'button', class: 'setup-skip', onclick: onSkip }, skipLabel) : null;
  const form = el('form', { class: 'first-run-form' },
    el('div', { class: 'first-run-fields' }, ...content),
    el('div', { class: 'first-run-actions' }, back, skip, submit));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const buttons = [submit, back, skip].filter(Boolean);
    buttons.forEach(button => { button.disabled = true; });
    submit.setAttribute('aria-busy', 'true');
    announce('');
    try { await onNext(); }
    catch (error) { if (form.isConnected) announce(error.message, true); }
    finally {
      buttons.forEach(button => { button.disabled = false; });
      submit.removeAttribute('aria-busy');
    }
  });
  return el('section', { class: 'first-run', 'aria-labelledby': 'first-run-title' },
    el('header', {}, el('orbit-native-orb', { size: 76, state: 'idle', 'aria-hidden': 'true' }),
      el('p', { class: 'setup-position' }, product + ' · ' + step + ' of ' + total),
      el('div', { class:'alumni-progress', role:'progressbar', 'aria-label':'Onboarding question',
        'aria-valuemin':1, 'aria-valuemax':total, 'aria-valuenow':step },
        ...Array.from({length:total},(_,i)=>el('span',{'data-complete':String(i<step)}))),
      el('h1', { id: 'first-run-title', tabindex: '-1' }, title),
      description ? el('p', { class: 'setup-description' }, description) : null),
    form);
}
