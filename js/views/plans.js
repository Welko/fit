import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { plural } from '../format.js';
import { exerciseById, state } from '../data/state.js';
import { planFromJson, planProblem, savePlan } from '../data/plans.js';
import { colorVar, legend, planThumb, topBar } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { go } from '../router.js';

/** Sets per muscle group: { categoryId: [fewest, most] } (most differs when the plan gives a range of sets). */
function setsPerGroup(plan) {
  const sets = {};
  for (const item of plan.items) {
    const cat = exerciseById(item.exerciseId)?.categoryId;
    if (cat == null) continue;
    const [lo, hi] = sets[cat] ?? [0, 0];
    const fewest = item.sets || 1; // an exercise without a number of sets counts as one
    sets[cat] = [lo + fewest, hi + Math.max(fewest, item.setsMax ?? fewest)];
  }
  return sets;
}

const mid = ([lo, hi]) => (lo + hi) / 2; // a range of sets counts as its middle
const size = sets => Object.values(sets).reduce((sum, range) => sum + mid(range), 0);

/** One bar per plan, as in History: a box per muscle group, as wide as its sets (the middle of a range); the plan with the most sets fills the width. A box is never too narrow for its number: the others give way. */
function bar(sets, max) {
  const boxes = state.categories.filter(c => sets[c.id] && mid(sets[c.id])).map(c => {
    const [lo, hi] = sets[c.id];
    const label = lo === hi ? hi : `${lo}–${hi}`;
    return `<span class="box" style="${colorVar(c.id)};flex-basis:calc(${(mid(sets[c.id]) / max) * 100}% - 2px)" title="${esc(c.name)} ${label}"><span>${label}</span></span>`;
  });
  return `<span class="track psets">${boxes.join('')}</span>`;
}

// Own training plans. Import reads a file made with Export on the plan screen.
export function render() {
  const sets = new Map(state.plans.map(plan => [plan, setsPerGroup(plan)]));
  const max = Math.max(1, ...[...sets.values()].map(size));
  const rows = state.plans.map(plan => `<a class="prow" href="#/plans/${plan.id}">
      ${planThumb(plan)}
      <span class="meta"><span class="name">${esc(plan.name)}</span>${size(sets.get(plan)) ? bar(sets.get(plan), max) : `<br><span class="mute small">${plural(plan.items.length, 'exercise')}</span>`}</span>
      ${icon('chev')}
    </a>`);
  return `${topBar('Training plans', null, `<a class="btn ink" href="#/plans/new">${icon('plus', 18)} New</a>`)}
    <div class="plist">${rows.join('') || '<div class="card empty">No plans yet. Make one, or import a plan file.</div>'}</div>
    <label class="btn wide import">Import plan file<input type="file" accept=".json,application/json" data-field="import" hidden></label>
    <p class="hint">Pick a plan on the training screen to see what's up next.</p>
    ${state.plans.length ? `${legend('lfix')}<div class="lfix-space"></div>` : ''}`;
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
