import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { plural } from '../format.js';
import { exerciseById, state } from '../data/state.js';
import { planFromCode, planFromJson, planProblem, savePlan, setsPerGroup } from '../data/plans.js';
import { openSheet } from '../ui/dialog.js';
import { colorVar, legend, planThumb, topBar } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { go } from '../router.js';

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

// Own training plans. Import: a code from a shared picture, or a file made with Export on the plan screen.
export function render() {
  const sets = new Map(state.plans.map(plan => [plan, setsPerGroup(plan)]));
  const max = Math.max(1, ...[...sets.values()].map(size));
  const rows = state.plans.map(plan => `<a class="prow" href="#/plans/${plan.id}">
      ${planThumb(plan)}
      <span class="meta"><span class="name">${esc(plan.name)}</span>${size(sets.get(plan)) ? bar(sets.get(plan), max) : `<br><span class="mute small">${plural(plan.items.length, 'exercise')}</span>`}</span>
      ${icon('chev')}
    </a>`);
  return `${topBar('Training plans', null, `<a class="btn ink" href="#/plans/new">${icon('plus', 18)} New</a>`)}
    <div class="plist">${rows.join('') || '<div class="card empty">No plans yet. Make one, or import one.</div>'}</div>
    <button class="btn wide import" data-act="importPlan">Import plan</button>
    <p class="hint">Pick a plan on the training screen to see what's up next.</p>
    ${state.plans.length ? `${legend('lfix')}<div class="lfix-space"></div>` : ''}`;
}

/** Saves an imported plan and opens it; false (with a message) if it cannot be kept. */
function keep(draft) {
  const problem = planProblem(draft);
  if (problem) {
    toast(problem);
    return false;
  }
  const plan = savePlan(draft);
  toast(`Imported “${plan.name}”`, { ok: true });
  go(`#/plans/${plan.id}`);
  return true;
}

async function fromFile(file) {
  try {
    return keep(planFromJson(JSON.parse(await file.text())));
  } catch (error) {
    toast(error instanceof SyntaxError ? 'This is not a Reps plan file.' : error.message);
    return false;
  }
}

async function fromCode(code, button) {
  const plain = code.replace(/[^0-9a-z]/gi, '').toUpperCase();
  if (plain.length !== 8) {
    toast('A code has 8 characters, like K7QM-2XPA.');
    return false;
  }
  button.disabled = true;
  try {
    return keep(await planFromCode(plain));
  } catch (error) {
    toast(error.kind === 'network' ? 'No connection. Try again when you are online.' : error.message);
    return false;
  } finally {
    button.disabled = false;
  }
}

/** K7QM2XPA → K7QM-2XPA while typing. */
const asCode = text => {
  const plain = text.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 8);
  return plain.length > 4 ? `${plain.slice(0, 4)}-${plain.slice(4)}` : plain;
};

export const actions = {
  /** A code (from a shared picture) first; a plan file below. */
  importPlan() {
    openSheet('Import a plan', `<input class="codein" data-code inputmode="text" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="9" placeholder="XXXX-XXXX" aria-label="Code">
      <p class="codehint">Got a code? Type it here.</p>
      <button class="btn ink wide" data-import-code>Import plan</button>
      <div class="or">or</div>
      <label class="btn wide">Choose a plan file<input type="file" accept=".json,application/json" data-plan-file hidden></label>`, {
      async onClick(ev, close) {
        const button = ev.target.closest('[data-import-code]');
        if (button && await fromCode(sheet.querySelector('[data-code]').value, button)) close();
      },
      onClose() {},
    });
    const sheet = [...document.querySelectorAll('.sheet')].at(-1);
    const input = sheet.querySelector('[data-code]');
    input.addEventListener('input', () => { input.value = asCode(input.value); });
    input.addEventListener('keydown', ev => { if (ev.key === 'Enter') sheet.querySelector('[data-import-code]').click(); });
    sheet.querySelector('[data-plan-file]').addEventListener('change', async ev => {
      const file = ev.target.files[0];
      ev.target.value = '';
      if (file && await fromFile(file)) sheet.closest('.scrim')?.remove();
    });
  },
};
