const form = document.querySelector('#settings-form');
const retention = document.querySelector('#retention');
const consent = document.querySelector('#provider-consent');
const note = document.querySelector('#save-note');
const saved = JSON.parse(localStorage.getItem('damnproof-preview-settings') || '{}');
if (saved.retention) retention.value = saved.retention;
consent.checked = saved.consent === true;
form.addEventListener('submit', (event) => {
  event.preventDefault();
  localStorage.setItem('damnproof-preview-settings', JSON.stringify({ retention: retention.value, consent: consent.checked }));
  note.textContent = 'Saved locally for this preview browser. Hosted account settings are not enabled yet.';
});
