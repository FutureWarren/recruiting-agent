const tabs = Array.from(document.querySelectorAll('.sample-tabs [role="tab"]'));
const reviewButton = document.querySelector('#review-application');
const approveButton = document.querySelector('#approve-application');
const draftButton = document.querySelector('#save-draft');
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
  const reviewed = applicationStage === 'reviewed';
  const submitted = applicationStage === 'submitted';
  reviewButton.hidden = reviewed || submitted;
  approveButton.hidden = !reviewed;
  const approvalNote = document.querySelector('#approval-note');
  approvalNote.hidden = !reviewed && !submitted;
  approvalNote.textContent = submitted ? 'Sample receipt · Northline’s Lever form confirmed the application.'
    : 'Approval is for this exact form and these answers. Try it here to see a sample employer receipt.';
  draftButton.textContent = draftSaved ? 'Sample draft saved' : 'Save sample draft';
  draftButton.disabled = draftSaved;
  const statuses = { prepared:'Awaiting review', reviewed:'Reviewed · awaiting approval', submitted:'Sample Lever receipt confirmed' };
  document.querySelector('#application-status').textContent = statuses[applicationStage];
  document.querySelector('#draft-status').textContent = draftSaved ? 'Sample draft saved' : 'Draft ready for review';

  let nextStep = 'Review the application prepared for Northline.';
  if (reviewed) nextStep = 'Approve the sample submission when the answers look right.';
  if (submitted) nextStep = draftSaved ? 'Your sample application receipt and saved draft are both here.'
    : 'Find a contact at Northline to ask about the role.';
  document.querySelector('#next-step').textContent = nextStep;
  nextButton.hidden = submitted && draftSaved;
  nextButton.dataset.stage = submitted ? 'outreach' : 'application';
  nextButton.textContent = submitted ? 'Find a referral contact' : 'View application';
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
  announcement.textContent = 'Sample application reviewed. Approval is required to submit.';
});
approveButton.addEventListener('click', () => {
  applicationStage = 'submitted';
  updateTracker();
  selectStage('tracker', true);
  announcement.textContent = 'Sample application approved. A fictional employer receipt is available.';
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
