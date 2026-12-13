// A plan as a read-only page, built from the app's own pieces; shared as a picture of it.
import { esc } from '../dom.js';
import { exerciseById } from '../data/state.js';
import { fmtRange, fmtTarget } from '../data/plans.js';
import { plural } from '../format.js';
import { categoryChip, planThumb, thumb } from './parts.js';

export function planSheet(plan) {
  const items = plan.items.filter(i => exerciseById(i.exerciseId));
  const setsMin = items.reduce((sum, i) => sum + (i.sets ?? 0), 0);
  const setsMax = items.reduce((sum, i) => sum + (i.setsMax ?? i.sets ?? 0), 0);
  const counts = [plural(items.length, 'exercise'), setsMin ? `${fmtRange(setsMin, setsMax)} sets` : ''].filter(Boolean).join(' · ');
  const rows = items.map(item => {
    const exercise = exerciseById(item.exerciseId);
    const target = fmtTarget(item);
    return `<div class="prow">${thumb(exercise)}
      <div class="meta"><div class="name">${esc(exercise.name)}</div>${categoryChip(exercise.categoryId)}
        ${target ? `<div class="ptarget">${esc(target)}</div>` : ''}
        ${item.note ? `<div class="small mute quote">“${esc(item.note)}”</div>` : ''}</div>
    </div>`;
  });
  return `<div class="pshare-head">${planThumb(plan)}<div><h1>${esc(plan.name)}</h1><div class="mute small">${counts}</div></div></div>
    ${plan.note?.trim() ? `<div class="card pnote">${esc(plan.note.trim())}</div>` : ''}
    <div class="plist">${rows.join('')}</div>`;
}
