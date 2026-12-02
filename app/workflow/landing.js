const tabs = Array.from(document.querySelectorAll('.sample-tabs [role="tab"]'));
const reviewButton = document.querySelector('#review-application');
const draftButton = document.querySelector('#save-draft');
const nextButton = document.querySelector('#tracker-next');
const announcement = document.querySelector('#sample-status');
let applicationReviewed = false;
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

function updateTracker(latestProgress) {
  document.querySelector('#latest-progress').textContent = latestProgress;
  reviewButton.textContent = applicationReviewed ? 'Marked as reviewed' : 'Mark as reviewed';
  reviewButton.disabled = applicationReviewed;
  draftButton.textContent = draftSaved ? 'Sample draft saved' : 'Save sample draft';
  draftButton.disabled = draftSaved;
  document.querySelector('#application-status').textContent = applicationReviewed ? 'Reviewed by you' : 'Awaiting review';
  document.querySelector('#draft-status').textContent = draftSaved ? 'Sample draft saved' : 'Draft ready for review';

  const needsDraft = applicationReviewed && !draftSaved;
  let nextStep = 'Review your application details on Northline’s site.';
  if (needsDraft) nextStep = 'Read your introduction to Jordan and save the draft.';
  if (applicationReviewed && draftSaved) nextStep = 'Your draft is saved. Return to Northline’s site to submit the application when you’re ready.';
  document.querySelector('#next-step').textContent = nextStep;
  nextButton.dataset.stage = needsDraft ? 'outreach' : 'application';
  nextButton.textContent = needsDraft ? 'Review the draft' : 'View application';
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
  applicationReviewed = true;
  updateTracker('Application reviewed');
  selectStage('tracker', true);
  announcement.textContent = 'Sample application marked as reviewed.';
});
draftButton.addEventListener('click', () => {
  draftSaved = true;
  updateTracker('Sample draft saved');
  selectStage('tracker', true);
  announcement.textContent = 'Sample draft saved to this walkthrough.';
});
document.querySelector('#reset-sample').addEventListener('click', () => {
  applicationReviewed = false;
  draftSaved = false;
  updateTracker('Role saved');
  selectStage('job', true);
  announcement.textContent = 'Sample restarted.';
});
