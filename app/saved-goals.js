import { api } from './api.js';
import { announce } from './ui.js';

export async function saveWorkspaceGoal(ctx, value) {
  const goal = value.trim();
  if (!goal) return;
  if (!ctx.profile?.name) throw Error('Set up your profile before saving goals.');
  const savedGoals = [...new Set([goal, ...(ctx.profile.savedGoals || [])])];
  if (savedGoals.length > 30) throw Error('Remove a saved goal before adding another.');
  const { profile } = await api('/api/workspace/profile', {
    method: 'PUT',
    body: { ...ctx.profile, savedGoals, expectedProfile: ctx.profile }
  });
  Object.assign(ctx.profile, profile);
  if (!ctx.signal.aborted) announce('Goal saved to Task history.');
}
