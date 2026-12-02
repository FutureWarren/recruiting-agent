const brief = document.getElementById('brief')
document.getElementById('apply-form').addEventListener('submit', event => {
  event.preventDefault()
  const message = document.documentElement.dataset.orbitApply === 'available'
    ? 'Opening your application workspace…'
    : 'Open this page in desktop Chrome with the Auto Apply version of Orbit enabled. You can prepare your application profile using the link above.'
  document.getElementById('apply-status').textContent = message
})
const job = new URLSearchParams(location.search).get('job')
if (job && job.length <= 1600 && /^https:\/\/jobs(?:\.eu)?\.lever\.co\//.test(job)) brief.value = job
