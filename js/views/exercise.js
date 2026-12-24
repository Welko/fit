import { esc } from '../dom.js';
import { canEdit, exerciseById } from '../data/state.js';
import { topBar } from '../ui/parts.js';
import { mountStats, statsCard } from '../ui/exercise-stats.js';
import { backTo } from '../router.js';

// An exercise's page: its progress, and a button to its details (exercise-edit.js).
export function render(param) {
  const exercise = exerciseById(Number(param));
  if (!exercise) return `${topBar('Exercise', backTo('#/exercises'))}<p class="mute">Exercise not found.</p>`;
  const details = `<a class="btn" href="#/exercises/${exercise.id}/edit">${canEdit(exercise) ? 'Edit' : 'Details'}</a>`;
  return topBar(esc(exercise.name), backTo('#/exercises'), details) + statsCard(exercise.id);
}

export function mount(root) {
  mountStats(root);
}
