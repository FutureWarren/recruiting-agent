// The official download section resolves the current installer for the device.
// Phones can use both sample journeys directly on this site.
const mobile = document.documentElement.classList.contains('orbit-mobile');
for (const button of document.querySelectorAll('[data-orbit-download]')) {
  button.href = mobile ? '/app/' : 'https://orbit-reaches.com/#download';
  if (mobile) button.textContent = 'Explore the demo ↗';
}
if (mobile) {
  document.getElementById('dl-meta').textContent = 'Auto Apply and Outreach';
  document.querySelector('.final .desktop-requirement').hidden = true;
}
