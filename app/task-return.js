import { api } from './api.js';

export const validTaskId = id => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id || '');
const keyFor = owner => 'orbit.web.last-task.' + owner;
const activeStates = new Set(['queued','running','paused_user','paused_browser','paused_attention']);
const applicationSteps = new Set(['preparing','needs_input','ready','approved','manual_submit','attempted']);

function needsAttention(task) {
  if (!task || ['stopped','failed'].includes(task.status)) return false;
  if (task.kind === 'web_application') {
    return applicationSteps.has(task.stage) && (task.status === 'completed' || activeStates.has(task.status));
  }
  if (task.kind !== 'web_people_search') return false;
  if (activeStates.has(task.status)) return true;
  if (task.status !== 'completed') return false;
  const preparation = task.outreachPreparation?.status;
  return ['requested','preparing'].includes(preparation) ||
    (preparation === 'awaiting_approval' && task.confirmedDraftCount === 0);
}

export function forgetTask(owner, id) {
  const key = keyFor(owner);
  if (!id || localStorage.getItem(key) === id) localStorage.removeItem(key);
}

export function rememberTask(owner, task) {
  if (!validTaskId(task?.id)) return;
  if (needsAttention(task)) localStorage.setItem(keyFor(owner), task.id);
  else forgetTask(owner, task.id);
}

export async function resumableTask(owner) {
  const key = keyFor(owner), id = localStorage.getItem(key);
  if (!id) return null;
  if (!validTaskId(id)) { forgetTask(owner,id); return null; }
  try {
    const { task } = await api('/api/workspace/tasks/' + id);
    if (localStorage.getItem(key) !== id) return null;
    if (task?.id === id && needsAttention(task)) return task;
    forgetTask(owner,id);
  } catch (error) {
    if ([403,404].includes(error.status)) forgetTask(owner,id);
    // A temporary error should leave the user's signed-in workspace and retry pointer available.
  }
  return null;
}
