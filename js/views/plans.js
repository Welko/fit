import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { plural } from '../format.js';
import { exerciseById, state } from '../data/state.js';
import { planFromJson, planProblem, savePlan } from '../data/plans.js';
import { dot, planThumb, topBar } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { go } from '../router.js';

/** Sets per muscle group, in the usual group order: "Chest 6 · Back 8–10". */
function setsPerGroup(plan) {
  const lo = {};
  const hi = {};
  for (const item of plan.items) {
    const cat = exerciseById(item.exerciseId)?.categoryId;
    if (cat == null) continue;
    lo[cat] = (lo[cat] ?? 0) + (item.sets ?? 0);
    hi[cat] = (hi[cat] ?? 0) + (item.setsMax ?? item.sets ?? 0);
  }
  const groups = state.categories.filter(c => hi[c.id]).map(c => `<span class="pgroup">${dot(c.id)}${esc(c.name)} <b>${lo[c.id] === hi[c.id] ? hi[c.id] : `${lo[c.id]}–${hi[c.id]}`}</b></span>`);
  return groups.length ? `<span class="pgroups">${groups.join('')}</span>` : `<span class="mute small">${plural(plan.items.length, 'exercise')}</span>`;
}

// Own training plans. Import reads a file made with Export on the plan screen.
export function render() {
  const rows = state.plans.map(plan => `<a class="prow" href="#/plans/${plan.id}">
      ${planThumb(plan)}
      <span class="meta"><span class="name">${esc(plan.name)}</span>${setsPerGroup(plan)}</span>
      ${icon('chev')}
    </a>`);
  return `${topBar('Training plans', null, `<a class="btn ink" href="#/plans/new">${icon('plus', 18)} New</a>`)}
    <div class="plist">${rows.join('') || '<div class="card empty">No plans yet. Make one, or import a plan file.</div>'}</div>
    <label class="btn wide import">Import plan file<input type="file" accept=".json,application/json" data-field="import" hidden></label>
    <p class="hint">Pick a plan on the training screen to see what's up next.</p>`;
}

export async function change(el) {
  if (el.dataset.field !== 'import' || !el.files[0]) return;
  let draft;
  try {
    draft = planFromJson(JSON.parse(await el.files[0].text()));
  } catch (error) {
    el.value = '';
    return toast(error instanceof SyntaxError ? 'This is not a Reps plan file.' : error.message);
  }
  const problem = planProblem(draft);
  if (problem) {
    el.value = '';
    return toast(problem);
  }
  const plan = savePlan(draft);
  toast(`Imported “${plan.name}”`);
  go(`#/plans/${plan.id}`);
}
