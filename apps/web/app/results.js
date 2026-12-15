const API_ORIGIN = 'https://damnproof-api.thecanvaplug.workers.dev';
const list = document.querySelector('#result-list');
const note = document.querySelector('#live-note');

function text(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

async function loadLiveResults() {
  try {
    const response = await fetch(`${API_ORIGIN}/v1/evaluations`, { credentials: 'include' });
    if (!response.ok) return;
    const payload = await response.json();
    if (!Array.isArray(payload.evaluations)) return;
    list.replaceChildren();
    if (payload.evaluations.length === 0) list.append(text('div', 'No stored results yet.', 'result-row'));
    for (const evaluation of payload.evaluations) {
      const row = document.createElement('div');
      row.className = 'result-row';
      const detail = document.createElement('div');
      detail.append(text('strong', String(evaluation.id || 'Evaluation')));
      detail.append(text('span', `Status: ${String(evaluation.status || 'unknown')}`));
      const actions = document.createElement('div');
      actions.className = 'result-status';
      actions.append(text('span', String(evaluation.status || 'unknown').toUpperCase(), evaluation.status === 'pass' ? 'neutral' : 'fail'));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-link';
      remove.textContent = 'Delete';
      remove.addEventListener('click', () => deleteEvaluation(String(evaluation.id), row));
      actions.append(remove);
      row.append(detail, actions);
      list.append(row);
    }
    note.textContent = 'Live tenant history loaded.';
  } catch { note.textContent = 'Live history is unavailable; the fixture remains visible.'; }
}

async function deleteEvaluation(id, row) {
  try {
    const response = await fetch(`${API_ORIGIN}/v1/evaluations/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
    if (!response.ok) throw new Error('delete failed');
    row.remove();
    note.textContent = 'Result deleted from this tenant history.';
  } catch { note.textContent = 'The result could not be deleted. Try again after the session is restored.'; }
}

loadLiveResults();
