const tabs = Array.from(document.querySelectorAll('.sample-tabs [role="tab"]'));
const reviewButton = document.querySelector('#review-application');
const approveButton = document.querySelector('#approve-application');
const receiptButton = document.querySelector('#check-receipt');
const draftButton = document.querySelector('#save-draft');
const draftSubject = document.querySelector('#draft-subject');
const draftBody = document.querySelector('#draft-body');
const originalSubject = draftSubject.textContent;
const originalBody = draftBody.textContent;
const nextButton = document.querySelector('#tracker-next');
const announcement = document.querySelector('#sample-status');
let applicationStage = 'prepared';
let draftSaved = false;

function selectStage(name, focusTab = false) {
  const selected = document.getElementById('tab-' + name);
  if (!tabs.includes(selected)) return;

  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
  if (focusTab) selected.focus({ preventScroll: true });
}

function updateTracker() {
  const confirmed = applicationStage === 'confirmed';
  reviewButton.hidden = applicationStage !== 'prepared';
  approveButton.hidden = applicationStage !== 'reviewed';
  receiptButton.hidden = applicationStage !== 'awaitingReceipt';
  const approvalNote = document.querySelector('#approval-note');
  const stages = {
    prepared: ['Awaiting review', 'Review the application prepared for Northline.', ''],
    reviewed: ['Reviewed · your action required', 'Complete verification and submit on Northline’s site.', 'Northline requires you to complete verification and click Submit on its Lever form. The button below simulates that step.'],
    awaitingReceipt: ['Employer receipt pending', 'Check Northline’s confirmation page from this role.', 'You’re back in Orbit after the sample submission. Check the employer’s confirmation page to verify receipt.'],
    confirmed: ['Sample Lever receipt confirmed', 'Find a contact at Northline to ask for a referral.', 'Sample receipt · Northline’s Lever confirmation page shows that it received the application.']
  };
  const [status, nextStep, instructions] = stages[applicationStage];
  approvalNote.hidden = !instructions;
  approvalNote.textContent = instructions;
  draftButton.textContent = draftSaved ? 'Sample draft saved' : 'Save sample draft';
  draftButton.disabled = draftSaved;
  if (!draftSaved) {
    draftSubject.textContent = confirmed ? 'Product Analyst referral at Northline' : originalSubject;
    draftBody.textContent = confirmed ? 'Hi Jordan, I applied for Northline’s Product Analyst role. In a class project I studied where customers drop off during onboarding. Would you be open to a short chat about how your team approaches that question? If my background sounds like a fit, I’d appreciate a referral.' : originalBody;
  }
  document.querySelector('#application-status').textContent = status;
  document.querySelector('#draft-status').textContent = draftSaved ? 'Sample draft saved' : 'Draft ready for review';
  document.querySelector('#next-step').textContent = confirmed && draftSaved
    ? 'Your sample application receipt and saved draft are both here.' : nextStep;
  nextButton.hidden = confirmed && draftSaved;
  nextButton.dataset.stage = confirmed ? 'outreach' : 'application';
  nextButton.textContent = confirmed ? 'Find a referral contact' : 'View application';
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => selectStage(tab.id.slice(4)));
  tab.addEventListener('keydown', event => {
    const destinations = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    selectStage(tabs[destinations[event.key]].id.slice(4), true);
  });
}

for (const control of document.querySelectorAll('[data-stage]')) {
  control.addEventListener('click', () => selectStage(control.dataset.stage, true));
}
document.querySelector('.sample-link').addEventListener('click', () => {
  selectStage('job', true);
});
reviewButton.addEventListener('click', () => {
  applicationStage = 'reviewed';
  updateTracker();
  approveButton.focus();
  announcement.textContent = 'Sample application reviewed. Continue on the employer’s form.';
});
approveButton.addEventListener('click', () => {
  applicationStage = 'awaitingReceipt';
  updateTracker();
  receiptButton.focus();
  announcement.textContent = 'Employer submission simulated. Check the receipt to confirm it.';
});
receiptButton.addEventListener('click', () => {
  applicationStage = 'confirmed';
  updateTracker();
  selectStage('tracker', true);
  announcement.textContent = 'Sample employer receipt confirmed. You can now look for a referral contact.';
});
draftButton.addEventListener('click', () => {
  draftSaved = true;
  updateTracker();
  selectStage('tracker', true);
  announcement.textContent = 'Sample draft saved to this walkthrough.';
});
document.querySelector('#reset-sample').addEventListener('click', () => {
  applicationStage = 'prepared';
  draftSaved = false;
  updateTracker();
  selectStage('job', true);
  announcement.textContent = 'Sample restarted.';
});
