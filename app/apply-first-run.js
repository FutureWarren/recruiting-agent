import { api } from './api.js';
import { applicationContact, firstRunStep, leaveFirstRun, readApplicationContact, readFirstRun, rememberApplicationContact, saveFirstRunProfile, writeFirstRun } from './first-run.js';
import { profileJobFilters } from './jobs.js';
import { resumeEditor } from './resume-editor.js';
import { el, field, input, link, muted } from './ui.js';

const product = 'auto-apply';
const goalFor = (role, location) => 'Apply to one ' + role + ' role' + (location ? ' in ' + location : '');

export function applyFirstRun(ctx) {
  const saved = readFirstRun(ctx, product);
  const defaults = profileJobFilters(ctx.profile);
  const draft = {
    step: Math.max(1, Math.min(4, Number(saved.step) || 1)),
    customEmail: saved.customEmail === true,
    name: saved.name ?? ctx.profile.name ?? '',
    role: saved.role ?? defaults?.role ?? '',
    location: saved.location ?? defaults?.location ?? ''
  };
  const expected = structuredClone(ctx.profile);
  const { email, emailValues } = applicationContact(ctx, true);
  const accountContact = email.value;
  const tabContact = readApplicationContact(ctx);
  email.value = tabContact ?? (draft.customEmail ? '' : accountContact);
  let returnStep = draft.customEmail && !tabContact && draft.name.trim() && draft.role.trim() ? Math.max(2, draft.step) : 2;
  if (!draft.name.trim() || !email.value.trim()) draft.step = 1;
  else if (!draft.role.trim() && draft.step > 2) draft.step = 2;

  const container = el('div', {});
  const editorKey = 'orbit.web.auto-apply-editor.' + ctx.owner;
  function store() { writeFirstRun(ctx, product, draft); }
  function go(step) {
    draft.step = step;
    store();
    show();
    container.querySelector('h1').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function pause() {
    if (!sessionStorage.getItem(editorKey)) {
      sessionStorage.setItem(editorKey, JSON.stringify({ mode: 'search', goal: '', role: '', location: '', limit: 1, batch: false }));
    }
    leaveFirstRun(ctx, product, { keepDraft: true });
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
      const name = detail('name', 'Your name', { autocomplete: 'name', required: true, maxlength: 160 });
      options.title = 'What name goes on your applications?';
      options.description = 'Use the name and contact email you want employers to see.';
      options.content = [name.field, field('Application email', email)];
      options.onNext = () => {
        if (!draft.name.trim()) { name.control.setCustomValidity('Enter your name.'); name.control.reportValidity(); return; }
        if (!email.value.trim() || !email.reportValidity()) return;
        go(returnStep);
        returnStep = 2;
      };
      options.skipLabel = 'Search roles without setup';
      options.onSkip = pause;
    } else if (draft.step === 2) {
      const role = detail('role', 'Job title', { required: true, maxlength: 120, placeholder: 'e.g. Product analyst' });
      const place = detail('location', 'Location (optional)', { maxlength: 100, placeholder: 'City, region or remote' });
      options.title = 'Which role are you looking for?';
      options.description = 'You can change this search before checking employer job boards.';
      options.content = [role.field, place.field];
      options.onNext = () => {
        if (!draft.role.trim()) { role.control.setCustomValidity('Enter a job title.'); role.control.reportValidity(); return; }
        go(3);
      };
    } else if (draft.step === 3) {
      const resume = resumeEditor(ctx, { application: true });
      options.title = 'Would you like to add a resume?';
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
      options.content = [summary, muted('Connect Chrome when you want Orbit to fill an employer form.'),
        link('Connect Chrome', '#settings/auto-apply/chrome/setup')];
      options.nextLabel = 'Save and open Auto Apply';
      options.onNext = async () => {
        const role = draft.role.trim(), place = draft.location.trim(), goal = goalFor(role, place);
        const newProfile = !expected.name && !expected.goal && !expected.preferences;
        await saveFirstRunProfile(ctx, {
          name: draft.name.trim(), goal: newProfile ? goal : expected.goal || '',
          preferences: expected.preferences || '', ...emailValues()
        }, expected, product);
        if (ctx.signal.aborted) return;
        let editor;
        try { editor = JSON.parse(sessionStorage.getItem(editorKey)) || {}; } catch { editor = {}; }
        // Preserve an open posting and both mode-specific drafts. The reviewed target becomes the search tab.
        sessionStorage.setItem(editorKey, JSON.stringify({ ...editor, mode: editor.mode === 'link' ? 'link' : 'search',
          role, location: place, limit: 1, goal, batch: true, searchVerb: 'apply' }));
        leaveFirstRun(ctx, product);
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
  show();
  return container;
}
