import { readApplicationContact, readFirstRun } from './first-run.js';
import { el, field, input, muted } from './ui.js';

export function applyProfileTransfer(ctx, fromSetup) {
  const intake = fromSetup ? readFirstRun(ctx, 'auto-apply') : {};
  const fullName = intake.name || ctx.profile?.name || '';
  const savedEmail = ctx.applicationEmail || ctx.account?.email || '';
  const currentEmail = fromSetup ? readApplicationContact(ctx) ?? (intake.customEmail ? '' : savedEmail) : savedEmail;
  const given = input('', { autocomplete: 'given-name', maxlength: 100 });
  const family = input('', { autocomplete: 'family-name', maxlength: 100 });
  const email = input(currentEmail, { type: 'email', autocomplete: 'email', required: true, maxlength: 254 });
  const feedback = el('p', { role: 'status', class: 'muted' });
  const form = el('form', {},
    fullName ? muted('Your application name · ' + fullName) : null,
    field('Given name', given), field('Family name', family), field('Email for this file', email),
    el('button', { type: 'submit', class: 'secondary' }, 'Download profile JSON'), feedback);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!given.value.trim() && !family.value.trim()) {
      feedback.textContent = 'Enter your given name, family name, or both as they should appear on applications.';
      given.focus();
      return;
    }
    try {
      const { validateAutofillProfile } = await import('../apply/profile/profile-state.mjs');
      if (ctx.signal.aborted) return;
      const { firstName, lastName, email: address } = validateAutofillProfile({
        firstName: given.value, lastName: family.value, email: email.value
      });
      const profile = { ...(firstName && { firstName }), ...(lastName && { lastName }), email: address };
      const contents = { format: 'orbit-application-profile', version: 1, profile };
      const url = URL.createObjectURL(new Blob([JSON.stringify(contents, null, 2) + '\n'], { type: 'application/json' }));
      const filename = 'orbit-application-profile.json';
      el('a', { href: url, download: filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      feedback.textContent = 'In Orbit Apply, choose the downloaded file under Import application profile, review your details, then select Save profile.';
    } catch (error) {
      feedback.textContent = error.message;
    }
  });
  return el('details', { class: 'extension-guide' },
    el('summary', {}, 'Use these details in Orbit Apply'),
    muted('Download your name and application email for the Orbit Apply extension. In the side panel, choose Apply → Your application profile to review them. Saved application answers and local résumés stay in this Chrome profile.'),
    form);
}
