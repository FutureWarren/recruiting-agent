import { readComposer, writeComposer } from './composer-draft.js';
import { api } from './api.js';
import { applicationContact, firstRunStep, leaveFirstRun, readApplicationContact, readFirstRun, rememberApplicationContact, saveFirstRunProfile, writeFirstRun } from './first-run.js';
import { profileJobFilters } from './jobs.js';
import { resumeEditor } from './resume-editor.js';
import { el, field, input, muted } from './ui.js';

const product = 'auto-apply';
const goalFor = (role, location) => 'Apply to one ' + role + ' role' + (location ? ' in ' + location : '');

export function applyFirstRun(ctx) {
  const saved = readFirstRun(ctx, product);
  const defaults = profileJobFilters(ctx.profile);
  const draft = {
    version: 2,
    step: saved.version === 2 && Number.isInteger(saved.step) && saved.step>=1 && saved.step<=4 ? saved.step : ({1:2,2:1,3:3,4:4}[saved.step] || 1),
    customEmail: saved.customEmail === true,
    name: saved.name ?? (ctx.profile.name || readFirstRun(ctx, 'outreach').name || ''),
    role: saved.role ?? defaults?.role ?? '',
    location: saved.location ?? defaults?.location ?? ''
  };
  const expected = structuredClone(ctx.profile);
  const { email, emailValues } = applicationContact(ctx, true);
  const accountContact = email.value;
  const tabContact = readApplicationContact(ctx);
  email.value = tabContact ?? (draft.customEmail ? '' : accountContact);
  let afterContact = saved.afterContact===4 ? 4 : 3;
  if (!draft.role.trim()) draft.step = 1;
  else if (draft.step > 2 && (!draft.name.trim() || !email.value.trim())) {
    afterContact = draft.step;
    draft.step = 2;
  }

  const container = el('div', {});
  const editorKey = 'orbit.web.auto-apply-editor.' + ctx.owner;
  function store() { writeFirstRun(ctx, product, { ...draft, afterContact }); }
  function go(step) {
    draft.step = step;
    store();
    show();
    container.querySelector('h1').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function pause() {
    const editor = readComposer(editorKey);
    const role = draft.role.trim();
    if (role || !editor) {
      writeComposer(editorKey, { ...editor, mode: 'search', role, location: draft.location.trim(),
        goal: '', limit: 1, batch: false, searchVerb: 'search' });
    }
    leaveFirstRun(ctx, product, { keepDraft: true, destination:'#jobs' });
  }
  function detail(key, label, options) {
    const control = input(draft[key], options);
    control.addEventListener('input', () => {
      draft[key] = control.value;
      control.setCustomValidity('');
      store();
    });
    return { control, field: field(label, control) };
  }
  function show() {
    const options = { product: 'Auto Apply', step: draft.step, total: 4, onBack: draft.step > 1 ? () => go(draft.step - 1) : null };
    if (draft.step === 1) {
      const role = detail('role', 'Job title', { required: true, maxlength: 120, placeholder: 'e.g. Product analyst' });
      const place = detail('location', 'Location (optional)', { maxlength: 100, placeholder: 'City, region or remote' });
      options.title = 'What jobs should Orbit apply for?';
      options.description = 'Start with one job title. Orbit will look for a matching opening on employer job boards.';
      options.content = [role.field, place.field];
      options.onNext = () => {
        if (!draft.role.trim()) { role.control.setCustomValidity('Enter a job title.'); role.control.reportValidity(); return; }
        go(2);
      };
    } else if (draft.step === 2) {
      const name = detail('name', 'Your name', { autocomplete: 'name', required: true, maxlength: 160 });
      options.title = 'What name goes on your applications?';
      options.description = 'Use the name and contact email you want employers to see.';
      options.content = [name.field, field('Application email', email)];
      options.onNext = () => {
        if (!draft.name.trim()) { name.control.setCustomValidity('Enter your name.'); name.control.reportValidity(); return; }
        if (!email.value.trim() || !email.reportValidity()) return;
        go(afterContact);
        afterContact = 3;
      };
      options.skipLabel = 'Search roles without setup';
      options.onSkip = pause;
    } else if (draft.step === 3) {
      const resume = resumeEditor(ctx, { application: true });
      options.title = 'Would you like to add a resume?';
      options.description = 'Keep your résumé on file or choose a new one. You can update it later.';
      options.content = resume.fields;
      options.nextLabel = 'Continue';
      const chooseFile = () => {
        container.querySelector('button[type=submit]').textContent = resume.file.files.length ? 'Upload and continue' : 'Continue';
      };
      resume.file.addEventListener('change', chooseFile);
      options.onNext = async () => {
        if (resume.file.files.length) await resume.uploadSelected();
        if (!ctx.signal.aborted) go(4);
      };
      options.onSkip = () => go(4);
      options.skipLabel = 'Skip resume';
    } else {
      options.title = 'Review your application details';
      const summary = el('dl', { class: 'setup-summary' });
      const row = (label, value) => summary.append(el('dt', {}, label), el('dd', {}, value));
      row('Name', draft.name.trim()); row('Application email', email.value.trim());
      row('Job title', draft.role.trim()); row('Location', draft.location.trim() || 'Any location');
      const resumeState = el('span', { role: 'status' }, 'Checking…');
      row('Resume', resumeState);
      api('/api/profile/resume', { signal: ctx.signal }).then(({ resume }) => {
        if (!ctx.signal.aborted) resumeState.textContent = resume?.filename || 'None on file';
      }).catch(() => { if (!ctx.signal.aborted) resumeState.textContent = 'Could not check resume status'; });
      options.content = [summary, muted('Next, review your search and prepare one application. Orbit will ask for Chrome when it needs the employer form.')];
      options.nextLabel = 'Save and open Auto Apply';
      options.onNext = async () => {
        const role = draft.role.trim(), place = draft.location.trim(), goal = goalFor(role, place);
        const newProfile = !expected.name && !expected.goal && !expected.preferences;
        await saveFirstRunProfile(ctx, {
          name: draft.name.trim(), goal: newProfile ? goal : expected.goal || '',
          preferences: expected.preferences || '', ...emailValues()
        }, expected, product);
        if (ctx.signal.aborted) return;
        localStorage.setItem('orbit.web.apply-target.' + ctx.owner, JSON.stringify({ role, location: place, limit: 1 }));
        const editor = readComposer(editorKey) || {};
        // Preserve an open posting and both mode-specific drafts. The reviewed target becomes the search tab.
        writeComposer(editorKey, { ...editor, mode: editor.mode === 'link' ? 'link' : 'search',
          role, location: place, limit: 1, goal, batch: true, searchVerb: 'apply' });
        leaveFirstRun(ctx, product, {destination:'#jobs'});
      };
    }
    if (!options.onSkip) {
      options.onSkip = pause;
      options.skipLabel = 'Search roles without setup';
    }
    container.replaceChildren(firstRunStep(options));
  }
  email.addEventListener('input', () => {
    draft.customEmail = Boolean(email.value.trim() && email.value.trim() !== accountContact);
    rememberApplicationContact(ctx, email.value);
    store();
  });
  store();
  show();
  return container;
}
