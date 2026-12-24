import { esc } from '../dom.js';
import { firstChars } from '../text.js';
import { icon } from '../icons.js';
import { fmtSeconds, initials, parseDuration, parseNumber } from '../format.js';
import { state, exerciseById, planById } from '../data/state.js';
import { deletePlan, fmtCode, planProblem, planToJson, savePlan, setsPerGroup, sharePlanCode } from '../data/plans.js';
import { categoryChip, colorVar, legend, planThumb, thumb, topBar } from '../ui/parts.js';
import { goalTrainings, setsByCategory } from '../stats.js';
import { startOfWeek } from '../dates.js';
import { pickExercise, pickSwap } from '../ui/exercise-grid.js';
import { confirmDialog, openSheet } from '../ui/dialog.js';
import { planSheet } from '../ui/plan-sheet.js';
import { viewImage } from '../ui/view-image.js';
import { toast } from '../ui/toast.js';
import { shareFile } from '../ui/share.js';
import { backTo, go, refresh } from '../router.js';

const GREY = '#686a6e';
let draft = null; // unsaved edits of the plan on screen

function draftFor(param) {
  if (draft?.param === param) return draft;
  const plan = param === 'new' ? null : planById(Number(param));
  draft = {
    param,
    found: param === 'new' || Boolean(plan),
    id: plan?.id ?? null,
    name: plan?.name ?? '',
    abbr: plan?.abbr ?? '',
    abbrTyped: Boolean(plan), // until typed, the icon text follows the name
    color: plan?.color ?? state.categories[0]?.color ?? GREY,
    note: plan?.note ?? '',
    items: (plan?.items ?? []).map(item => ({ ...item })),
  };
  draft.saved = editable(draft); // to tell whether anything was changed
  return draft;
}

const editable = d => JSON.stringify([d.name, d.abbr, d.color, d.note, d.items]);

/** Changes not saved yet: leaving the screen asks first (router.js). */
export const unsaved = () => Boolean(draft?.found && editable(draft) !== draft.saved);

/** Leaving without saving: the edits are dropped. */
export function discard() {
  draft = null;
}

export function enter() {
  draft = null;
}

const numberField = (k, name, label, value, time = false) => `<label>${label}
  <input inputmode="${name === 'weight' ? 'decimal' : 'numeric'}" data-k="${k}" data-field="${name}"${time ? ' data-duration' : ''}
    value="${value == null ? '' : time ? fmtSeconds(value) : value}"></label>`;

function itemRow(item, k, count) {
  const exercise = exerciseById(item.exerciseId);
  const time = exercise.measure === 'time';
  const unit = time ? 'Time' : 'Reps';
  return `<div class="pitem">
    <div class="ex-h"><button class="swap" data-act="swap" data-k="${k}" aria-label="${esc(exercise.name)}: change exercise">${thumb(exercise)}</button><div class="meta"><div class="name">${esc(exercise.name)}</div>${categoryChip(exercise.categoryId)}</div>
      <button class="ic" data-act="move" data-k="${k}" data-by="-1" aria-label="Move up" ${k === 0 ? 'disabled' : ''}>${icon('up')}</button>
      <button class="ic" data-act="move" data-k="${k}" data-by="1" aria-label="Move down" ${k === count - 1 ? 'disabled' : ''}>${icon('down')}</button>
      <button class="ic" data-act="removeItem" data-k="${k}" aria-label="Remove">${icon('x')}</button>
    </div>
    <div class="tgt">
      ${numberField(k, 'sets', 'Sets', item.sets)}
      ${numberField(k, 'setsMax', 'to', item.setsMax)}
      ${numberField(k, 'min', unit, item.min, time)}
      ${numberField(k, 'max', 'to', item.max, time)}
      ${numberField(k, 'weight', 'kg', item.weight)}
    </div>
    <textarea class="note grow" rows="1" data-k="${k}" data-field="itemNote" placeholder="Note, e.g. per arm, alternate with next" maxlength="200">${esc(item.note ?? '')}</textarea>
  </div>`;
}

export function render(param) {
  const d = draftFor(param);
  if (!d.found) return `${topBar('Plan', backTo('#/plans'))}<p class="mute">Plan not found.</p>`;
  const colors = [...new Set([...state.categories.map(c => c.color), GREY])];
  const swatches = colors.map(c => `<button class="swatch${c === d.color ? ' on' : ''}" style="--c:${c}" data-act="color" data-color="${c}" aria-label="Colour ${c}"></button>`);
  const exportButton = d.id ? `<button class="ic" data-act="export" aria-label="Share">${icon('share')}</button>` : '';

  return `${topBar(d.id ? 'Edit plan' : 'New plan', backTo('#/plans'), exportButton)}
    <div class="phead">
      <div class="pthumb">${planThumb(d, { large: true })}</div>
      <div>
        <label class="field">Name<input data-field="name" value="${esc(d.name)}" placeholder="e.g. Gym A" maxlength="60" autocomplete="off"></label>
        <label class="field">Icon text<input class="abbr" data-field="abbr" value="${esc(d.abbr)}" autocomplete="off" autocapitalize="characters"></label>
      </div>
    </div>
    <div class="field">Colour<div class="swatch-row">${swatches.join('')}</div></div>
    <label class="field">Notes<textarea class="grow" data-field="note" rows="3" maxlength="1000" placeholder="Warm-up, setup, …">${esc(d.note)}</textarea></label>
    <div class="field">Exercises</div>
    ${d.items.map((item, k) => itemRow(item, k, d.items.length)).join('')}
    <button class="btn wide" data-act="addItem">${icon('plus', 18)} Add exercise</button>
    <button class="btn ink wide save" data-act="save">Save</button>
    ${d.id ? '<button class="btn wide danger" data-act="delete">Delete plan</button>' : ''}
    ${weekGoals()}`;
}

/** A ring from angle a to b (fractions of a turn, from the top, clockwise), R outside, r inside. */
function sector(a, b, R, r) {
  const at = (f, rad) => {
    const t = 2 * Math.PI * f;
    return `${(22 + rad * Math.sin(t)).toFixed(2)} ${(22 - rad * Math.cos(t)).toFixed(2)}`;
  };
  if (b - a >= 0.999) b = a + 0.999; // a full turn: an arc cannot end where it starts
  const large = b - a > 0.5 ? 1 : 0;
  return `M${at(a, R)}A${R} ${R} 0 ${large} 1 ${at(b, R)}L${at(b, r)}A${r} ${r} 0 ${large} 0 ${at(a, r)}Z`;
}

/** One goal: done this week, and on top of it what this plan adds, as an arc on the ring. */
function goalRing(c, done, plan) {
  const goal = state.goals[c.id];
  const now = Math.min(1, done / goal);
  const after = Math.min(1, (done + plan) / goal);
  const R = 21.2, r = 16; // as thick as the rings in History
  const parts = [`<path class="trk" d="${sector(0, 0.999, R, r)}"/>`];
  if (now > 0) parts.push(`<path class="dn" d="${sector(0, now, R, r)}"/>`);
  if (after > now) parts.push(`<path class="pl" d="${sector(now, after, R, r)}"/>`);
  // Already met this week: a solid dot, as in History.
  if (done >= goal) parts.splice(0, parts.length, '<circle class="dn" cx="22" cy="22" r="22"/>');
  const met = done >= goal ? ' met' : '';
  return `<span class="pgoal${met}" style="${colorVar(c.id)}" title="${esc(c.name)}: ${done} done, ${plan} in this plan, goal ${goal}">
    <svg viewBox="0 0 44 44" width="26" height="26">${parts.join('')}</svg>
    <span class="n"><span>${done}</span><span>${goal}</span></span>
    <span class="add">${plan ? `+${plan}` : ''}</span></span>`;
}

/** The rings: sets done this week and what the plan adds (the lower number of a range). */
function goalRingsFor() {
  // what counts towards this week's goals (a training can count towards the week before)
  const done = setsByCategory(goalTrainings(startOfWeek(new Date())));
  const plan = setsPerGroup(draft);
  const rings = state.categories.filter(c => state.goals[c.id]).map(c => goalRing(c, done[c.id] ?? 0, plan[c.id]?.[0] ?? 0));
  return `<div class="pgoals">${rings.join('')}</div>`;
}

/** This week's goals at the bottom of the screen, while planning, with what this plan would add: only with a goal set. */
function weekGoals() {
  const withGoals = state.categories.filter(c => state.goals[c.id]);
  if (!withGoals.length) return '';
  return `<div class="lfix wgoals"><div class="small mute">This week, with this plan</div>${goalRingsFor()}${legend('', withGoals)}</div>
    <div class="lfix-space wgoals-space"></div>`;
}

export function input(el) {
  const field = el.dataset.field;
  if (field === 'name') {
    draft.name = el.value;
    if (!draft.abbrTyped) {
      draft.abbr = initials(el.value);
      el.closest('#app').querySelector('.abbr').value = draft.abbr;
      el.closest('#app').querySelector('.pthumb').innerHTML = planThumb(draft, { large: true });
    }
  } else if (field === 'abbr') {
    // Two characters; an emoji counts as one.
    const abbr = firstChars(el.value, 2);
    if (abbr !== el.value) el.value = abbr;
    draft.abbr = abbr.toUpperCase();
    draft.abbrTyped = true;
    el.closest('#app').querySelector('.pthumb').innerHTML = planThumb(draft, { large: true });
  } else if (field === 'note') {
    draft.note = el.value;
  } else if (field === 'itemNote') {
    draft.items[Number(el.dataset.k)].note = el.value;
  } else if (['sets', 'setsMax', 'min', 'max', 'weight'].includes(field)) {
    const n = 'duration' in el.dataset ? parseDuration(el.value) : parseNumber(el.value);
    draft.items[Number(el.dataset.k)][field] = n === null ? null : field === 'weight' ? n : Math.round(n);
    // The goal rings follow the number of sets as it is typed (in place: the keyboard stays open).
    if (field === 'sets' || field === 'setsMax') {
      const rings = document.querySelector('.wgoals .pgoals');
      if (rings) rings.outerHTML = goalRingsFor();
    }
  }
}

/** Resolves with 'image', 'file' or null. */
function pickShare() {
  const option = (value, name, sub) => `<button class="opt" data-how="${value}"><span class="meta"><span class="name">${name}</span><br><span class="mute small">${sub}</span></span></button>`;
  return new Promise(resolve => {
    openSheet('Share plan', option('image', 'Image', 'A picture of the plan, with a code to copy it in Reps')
      + option('file', 'File', 'For importing into Reps'), {
      onClick(ev, close) {
        const button = ev.target.closest('[data-how]');
        if (button) close(button.dataset.how);
      },
      onClose: resolve,
    });
  });
}

export const actions = {
  color(el) {
    draft.color = el.dataset.color;
    refresh();
  },
  async addItem() {
    const exerciseId = await pickExercise();
    if (exerciseId === null) return;
    draft.items.push({ exerciseId, sets: null, setsMax: null, min: null, max: null, weight: null, note: null });
    refresh();
    window.scrollTo(0, document.body.scrollHeight);
  },
  move(el) {
    const k = Number(el.dataset.k);
    const to = k + Number(el.dataset.by);
    [draft.items[k], draft.items[to]] = [draft.items[to], draft.items[k]];
    refresh();
  },
  /** Another exercise in its place; its sets, reps and weight stay. */
  async swap(el) {
    const item = draft.items[Number(el.dataset.k)];
    const exerciseId = await pickSwap(exerciseById(item.exerciseId));
    if (exerciseId == null || exerciseId === item.exerciseId) return;
    item.exerciseId = exerciseId;
    refresh();
  },
  removeItem(el) {
    draft.items.splice(Number(el.dataset.k), 1);
    refresh();
  },
  async save() {
    const name = draft.name.trim();
    const problem = planProblem(draft);
    if (problem) return toast(problem);
    savePlan({ ...draft, name, abbr: draft.abbr.trim() });
    draft = null;
    go('#/plans');
  },
  async delete() {
    const plan = planById(draft.id);
    const ok = await confirmDialog({
      title: `Delete “${plan.name}”?`,
      text: 'Trainings that followed it are kept. Export it first if you may want it back.',
      ok: 'Delete',
    });
    if (!ok) return;
    deletePlan(plan);
    draft = null;
    go('#/plans');
  },
  async export() {
    const plan = planById(draft.id);
    const how = await pickShare();
    if (!how) return;
    const base = plan.name.replace(/[^\w -]+/g, '').trim() || 'plan';
    if (how === 'file') {
      return shareFile(new File([JSON.stringify(planToJson(plan), null, 2)], `${base}.json`, { type: 'application/json' }));
    }
    // A picture, with a code to copy the plan (needs a connection; without one, the picture alone).
    let code = null;
    try {
      code = await sharePlanCode(plan);
    } catch (error) {
      toast(error.kind === 'network' ? 'No connection: the picture goes without a code.' : error.message);
    }
    const file = new File([await viewImage(planSheet(plan, { code }))], `${base}.png`, { type: 'image/png' });
    await shareFile(file, code ? `Copy “${plan.name}” in Reps with the code ${fmtCode(code)} (Plans → Import plan, for 7 days).` : undefined);
  },
};
