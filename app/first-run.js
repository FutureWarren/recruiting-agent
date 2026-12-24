import { api } from './api.js';
import { announce, el, input } from './ui.js';

const keyFor = (ctx, product) => 'orbit.web.first-run.' + ctx.owner + '.' + product;

// Short intake answers follow the account on this browser. The application email stays tab-scoped.
function readValue(key) {
  for (const storage of [sessionStorage, localStorage]) {
    try { const value=storage.getItem(key); if(value!==null)return value; }
    catch { /* Try the other storage area. */ }
  }
  return null;
}
function storeValue(key, value) {
  try { localStorage.setItem(key,value); sessionStorage.removeItem(key); return; }
  catch {
    // A full disk must not leave an old local draft ahead of this tab's newer one.
    try { sessionStorage.setItem(key,value); }
    catch { throw Error('Orbit couldn’t save your answers. Free some browser storage and try again.'); }
    announce('Browser storage is full. Your latest answers are saved in this tab only.',true);
  }
}
export function readFirstRun(ctx, product) {
  try { return JSON.parse(readValue(keyFor(ctx,product))) || {}; }
  catch { return {}; }
}
export function writeFirstRun(ctx, product, draft) {
  storeValue(keyFor(ctx,product),JSON.stringify(draft));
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
  for(const storage of [sessionStorage,localStorage])storage.removeItem(keyFor(ctx,product)+'.deferred');
}
export function isFirstRunDeferred(ctx, product) {
  return readValue(keyFor(ctx, product) + '.deferred') === '1';
}
export function deferFirstRun(ctx, product) {
  storeValue(keyFor(ctx, product) + '.deferred', '1');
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

export function firstRunProgress(product,step,total) {
  const number=value=>String(value).padStart(2,'0');
  // The first answer can decide how many questions follow. Say no number until then.
  if(!total)return el('div',{class:'first-progress'},el('div',{class:'first-meter'},el('span',{class:'first-eyebrow'},product)));
  return el('div',{class:'first-progress'},
      el('div', { class:'first-meter' },el('span', {class:'first-eyebrow'},product),
        el('span',{class:'first-count','aria-hidden':'true'},number(step),el('span',{},' / '+number(total)))),
      el('div', { class:'alumni-progress', role:'progressbar', 'aria-label':'Onboarding question',
        'aria-valuemin':1, 'aria-valuemax':total, 'aria-valuenow':step, 'aria-valuetext':step+' of '+total },
        ...Array.from({length:total},(_,i)=>el('span',{'data-complete':String(i<step)}))));
}

// Match the Desktop FirstRunConversation hierarchy and keep a native form for Enter.
export function firstRunStep({ product, step, total, title, description, content = [],
  nextLabel = 'Continue', canSubmit, onNext, onBack, onSkip, skipLabel = 'Skip for now',
  kicker, busyLabel, singleAnswer = false }) {
  const arrow = text => el('span', { 'aria-hidden':'true' }, text);
  const submit = el('button', { type:'submit', class:'primary' }, nextLabel, arrow('→'));
  const back = onBack ? el('button', { type:'button', class:'first-back', onclick:onBack }, arrow('←'), 'Back') : null;
  const skip = onSkip ? el('button', { type:'button', class:'setup-skip', onclick:onSkip }, skipLabel) : null;
  const errorNotice=el('p',{role:'alert',hidden:true});
  const form = el('form', { class:'first-run-form' },
    el('div', { class:'first-run-fields' }, ...content),errorNotice,
    el('div', { class:'first-run-actions' }, skip, back, submit),
    singleAnswer ? el('div', {class:'first-enter','aria-hidden':'true'},'Press Enter to continue ↵') : null);
  let busy=false;
  function update() { submit.disabled=busy || Boolean(canSubmit && !canSubmit()); }
  // A file picker reports its choice with change, after input.
  form.addEventListener('input',update);
  form.addEventListener('change',update);
  update();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || submit.disabled) return;
    busy=true;
    const buttons = [submit, back, skip].filter(Boolean);
    buttons.forEach(button => { button.disabled = true; });
    submit.setAttribute('aria-busy', 'true');
    if(busyLabel)submit.replaceChildren(busyLabel);
    errorNotice.hidden=true;
    announce('');
    try { await onNext(); }
    catch (error) {
      if(form.isConnected && form.closest('dialog')){
        errorNotice.textContent=error.message;errorNotice.hidden=false;
      }else if(form.isConnected)announce(error.message,true);
    }
    finally {
      busy=false;
      buttons.forEach(button => { button.disabled = false; });
      update();
      if(busyLabel)submit.replaceChildren(nextLabel,arrow('→'));
      submit.removeAttribute('aria-busy');
    }
  });
  return el('section', { class:'first-run desktop-question'+(step===total?' first-review':''), 'aria-labelledby':'first-run-title' },
    el('header', {},
      firstRunProgress(product,step,total),
      step===total ? el('orbit-native-orb', {size:73,state:'idle','aria-hidden':'true'}) : null,
      kicker ? el('p',{class:'first-kicker'},kicker) : null,
      el('h1', { id:'first-run-title', tabindex:'-1' }, title),
      description ? el('p', {id:'first-run-description', class:'setup-description'}, description) : null),
    form);
}
