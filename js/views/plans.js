import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { plural } from '../format.js';
import { state } from '../data/state.js';
import { planFromJson, savePlan } from '../data/plans.js';
import { planThumb, topBar } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { shareFile } from '../ui/share.js';
import { planFormatText } from '../data/plan-format.js';
import { go } from '../router.js';

// Own training plans. Import reads a file made with Export on the plan screen, or written
// by hand or by an AI agent following the plan format guide.
export function render() {
  const rows = state.plans.map(plan => `<a class="prow" href="#/plans/${plan.id}">
      ${planThumb(plan)}
      <span class="meta"><span class="name">${esc(plan.name)}</span><br><span class="mute small">${plural(plan.items.length, 'exercise')}</span></span>
      ${icon('chev')}
    </a>`);
  return `${topBar('Training plans', null, `<a class="btn ink" href="#/plans/new">${icon('plus', 18)} New</a>`)}
    <div class="plist">${rows.join('') || '<div class="card empty">No plans yet. Make one, or import a plan file.</div>'}</div>
    <label class="btn wide import">Import plan file<input type="file" accept=".json,application/json" data-field="import" hidden></label>
    <button class="btn wide import" data-act="format">Download plan format</button>
    <p class="hint">The plan format explains how to write a plan file, e.g. to give an AI a written workout to convert.</p>
    <p class="hint">Pick a plan on the training screen to see what's up next.</p>`;
}

export const actions = {
  async format() {
    await shareFile(new File([planFormatText()], 'Reps plan format.md', { type: 'text/markdown' }));
  },
};

export async function change(el) {
  if (el.dataset.field !== 'import' || !el.files[0]) return;
  let draft;
  try {
    draft = planFromJson(JSON.parse(await el.files[0].text()));
  } catch (error) {
    el.value = '';
    return toast(error instanceof SyntaxError ? 'This is not a Reps plan file.' : error.message);
  }
  const plan = await savePlan(draft);
  toast(`Imported “${plan.name}”`);
  go(`#/plans/${plan.id}`);
}
