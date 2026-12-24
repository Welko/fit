import { $, esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDay, fmtSeconds, fmtTime, fmtTimeInput, parseDuration, parseNumber, withTime } from '../format.js';
import { state, currentTraining, exerciseById, keyOf, planById, trainingByKey } from '../data/state.js';
import { fmtTarget, remainingItems } from '../data/plans.js';
import { syncLabel } from '../data/sync.js';
import {
  addExercise, addSet, archiveTraining, dropEmptyExercises, loggedSets, endBreaks, finishTraining, isRunningBreak, isRunningExercise, setNumbers,
  lastEndedBreak, resumeBreak, logSet, cycleRow, moveRow, addBreakAt,
  removeItem, removeSet, saveEnd, saveItem, saveSet, saveStart, saveTrainingNote, setPrevWeek, setTrainingPlan, startBreak,
} from '../data/trainings.js';
import { previousSets } from '../stats.js';
import { categoryChip, planThumb, thumb, timer, topBar } from '../ui/parts.js';
import { confirmDialog, openSheet } from '../ui/dialog.js';
import { pickExercise, pickSwap } from '../ui/exercise-grid.js';
import { toast } from '../ui/toast.js';
import { backTo, go, refresh } from '../router.js';
import { zeroClears } from '../steps.js';
import { addDays, isoWeek, startOfWeek } from '../dates.js';

// Every exercise shows its sets plus one empty row. Typing into the empty
// row turns it into a set and adds a new empty row below. Tapping a set's
// number (not the first) marks it as continuing the set before: it loses its number.
// #/training is the training in progress; #/training/<id> edits a finished one.

let plannedEnd = null; // { trainingId, ms }: end time typed in before finishing
let shownId = null; // key from the URL, or null for the training in progress

const shown = () => (shownId === null ? currentTraining() : trainingByKey(shownId));
const itemOf = el => shown()?.items[Number(el.dataset.k)];

/** The plan's target for an exercise, if the training follows a plan that has it. */
const targetFor = (training, exerciseId) => planById(training.planId)?.items.find(i => i.exerciseId === exerciseId) ?? null;
const range = (target, show = v => v) => (target.min !== null && target.max !== null && target.max !== target.min
  ? `${show(target.min)}–${show(target.max)}` : show(target.min ?? target.max ?? null));

function noteButton(item, k) {
  return `<button class="ic${item.note !== null ? ' on' : ''}" data-act="note" data-k="${k}" aria-label="Note">${icon('note')}</button>`;
}

function noteInput(item, k) {
  if (item.note === null) return '';
  return `<textarea class="note grow" rows="1" data-k="${k}" data-field="note" placeholder="Short note" maxlength="500">${esc(item.note)}</textarea>`;
}

/** Which way a row can be moved (js/ui/mover.js): among the rows, not past the empty one at the end. */
function moveWays(item, i) {
  const up = i > 0 && i < item.sets.length;
  const down = i < item.sets.length - 1;
  return up && down ? 'both' : up ? 'up' : down ? 'down' : '';
}

function setRow(training, item, k, i) {
  const set = item.sets[i];
  const field = name => `data-k="${k}" data-i="${i}" data-field="${name}"`;
  const ways = moveWays(item, i);
  if (set?.isBreak) {
    return `<div class="set brow">
    <button class="num i" data-act="cycle" data-move="${ways}" ${field('cycle')} aria-label="Break. Tap to make it a set">${icon('pause', 16)}</button>
    <input inputmode="numeric" ${field('value')} data-duration data-dial="time" value="${set.value === null ? '' : fmtSeconds(set.value)}" aria-label="Break">
    <span class="u"></span>
  </div>`;
  }
  const exercise = exerciseById(item.exerciseId);
  const timed = exercise.measure === 'time';
  const unit = timed ? '' : 'reps'; // a time reads 1:30 on its own
  const show = v => (timed && typeof v === 'number' ? fmtSeconds(v) : v);
  const hints = previousSets(exercise.id, training);
  const n = item.sets.slice(0, i).filter(s => !s.isBreak).length; // breaks don't count
  const last = hints[n] ?? hints.at(-1);
  // The plan's reps range and weight win over last time's numbers.
  const target = targetFor(training, exercise.id);
  const hint = { value: (target && range(target, show)) ?? show(last?.value), weight: target?.weight ?? last?.weight };
  // Typing only a weight fills the reps with the hint's number (the lower one of a range).
  const fill = target?.min ?? target?.max ?? last?.value ?? '';
  const number = set ? setNumbers(item.sets)[i] ?? '' : '';
  const numberCell = set
    ? `<button class="num i" data-act="cycle" data-move="${ways}" ${field('cycle')} aria-label="${set.continues ? 'Continues the set before' : 'Set'}. Tap to change">${number}</button>`
    : '<span class="num i"></span>';
  return `<div class="set">
    ${numberCell}
    <input inputmode="numeric" ${field('value')}${timed ? ' data-duration data-dial="time"' : ' data-dial="1"'} data-zero-clears value="${set?.value == null ? '' : show(set.value)}" placeholder="${hint?.value ?? ''}" data-fill="${fill}" aria-label="Set ${n + 1} ${timed ? 'time' : 'reps'}">
    <span class="u">${unit}</span>
    <input inputmode="decimal" ${field('weight')} data-dial="kg" data-zero-clears value="${set?.weight ?? ''}" placeholder="${hint?.weight ?? ''}" aria-label="Set ${n + 1} weight">
    <span class="u">kg</span>
  </div>`;
}

/** Start and end time of an exercise, with its length (or a timer while it runs). */
function timesRow(training, item, k) {
  const input = (field, ms, label) => `<input type="time" data-k="${k}" data-field="${field}" value="${ms === null ? '' : fmtTimeInput(ms)}" aria-label="${label}">`;
  const length = isRunningExercise(item) && training.end === null ? timer(item.start)
    : item.start !== null && item.end !== null ? `${Math.round((item.end - item.start) / 6e4)} min` : '';
  return `<div class="extimes">${input('exStart', item.start, 'Exercise start')}<span>–</span>${input('exEnd', item.end, 'Exercise end')}<span class="len">${length}</span></div>`;
}

function exerciseCard(training, item, k) {
  const exercise = exerciseById(item.exerciseId);
  const rows = Array.from({ length: item.sets.length + 1 }, (_, i) => setRow(training, item, k, i));
  const removeButton = item.sets.length
    ? ''
    : `<button class="ic" data-act="remove" data-k="${k}" aria-label="Remove exercise">${icon('x')}</button>`;
  return `<div class="ex">
    <div class="ex-h">
      <button class="swap" data-act="swap" data-k="${k}" aria-label="${esc(exercise.name)}: change exercise">${thumb(exercise)}</button>
      <div class="meta"><div class="name">${esc(exercise.name)}</div>${categoryChip(exercise.categoryId)}</div>
      ${noteButton(item, k)}${removeButton}
    </div>
    ${timesRow(training, item, k)}
    ${planLine(training, item)}
    ${noteInput(item, k)}
    <div class="sets">${rows.join('')}</div>
  </div>`;
}

function planLine(training, item) {
  const target = targetFor(training, item.exerciseId);
  if (!target) return '';
  const text = [fmtTarget(target), target.note].filter(Boolean).join(' · ');
  return text ? `<div class="planline">Plan: ${esc(text)}</div>` : '';
}

function upNext(training) {
  const plan = planById(training.planId);
  if (!plan) return `<button class="planbtn none" data-act="plan">${icon('list', 18)} Follow a plan</button>`;
  const left = remainingItems(plan, training);
  const done = plan.items.length - left.length;
  const cards = left.map(target => {
    const exercise = exerciseById(target.exerciseId);
    const sub = [fmtTarget(target), target.note].filter(Boolean).join(' · ');
    return `<button class="ghost" data-act="planAdd" data-id="${exercise.id}">${thumb(exercise)}
      <span class="meta"><span class="name">${esc(exercise.name)}</span>${sub ? `<br><span class="mute small">${esc(sub)}</span>` : ''}</span>
      <span class="add">${icon('plus')}</span></button>`;
  });
  return `<section class="upnext">
    <div class="uh"><h2>Up next</h2>
      <button class="planbtn" data-act="plan" aria-label="Change plan"><span class="pname">${esc(plan.name)}</span>${icon('caret', 18)}</button>
      <span class="mute small">${done} of ${plan.items.length}</span></div>
    <div class="pbar"><i style="width:${plan.items.length ? Math.round((100 * done) / plan.items.length) : 100}%"></i></div>
    ${plan.note ? `<p class="small mute pnote">${esc(plan.note)}</p>` : ''}
    ${cards.join('') || `<div class="pdone">${icon('check', 18)} Plan complete</div>`}
  </section>`;
}

/** Resolves with the chosen plan id, null for no plan, or undefined if dismissed. */
function pickPlan(training) {
  const option = (id, th, name, sub) => `<button class="opt${(training.planId ?? '') === id ? ' on' : ''}" data-plan="${id}">${th}
    <span class="meta"><span class="name">${esc(name)}</span><br><span class="mute small">${sub}</span></span></button>`;
  const plans = state.plans.map(p => option(p.id, planThumb(p), p.name, `${p.items.length} exercises`));
  const none = option('', `<div class="th" style="--c:#686a6e">${icon('x')}</div>`, 'No plan', 'Just log freely');
  const help = state.plans.length ? '' : '<p class="mute small">You have no plans yet. Make them under Home → Training plans.</p>';
  return new Promise(resolve => {
    openSheet('Follow a plan', plans.join('') + none + help, {
      onClick(ev, close) {
        const option = ev.target.closest('[data-plan]');
        if (option) close(option.dataset.plan);
      },
      onClose: value => resolve(value === null ? undefined : value === '' ? null : Number(value)),
    });
  });
}

function breakCard(item, k) {
  const duration = isRunningBreak(item)
    ? `<span class="num">${timer(item.breakStartedAt)}</span>`
    : `<input class="brmin" inputmode="numeric" data-duration data-dial="time" data-k="${k}" data-field="breakTime" value="${fmtSeconds(item.breakSeconds)}" aria-label="Break length">`;
  return `<div class="brk">
    <div class="ex-h">${icon('pause')}<div class="meta name">Break</div>${duration}${noteButton(item, k)}</div>
    ${noteInput(item, k)}
  </div>`;
}

/** Break; End while one runs; Resume right after one ended. */
function breakButton(training) {
  const [act, label] = training.items.some(isRunningBreak) ? ['endBreak', 'End']
    : lastEndedBreak(training) ? ['resumeBreak', 'Resume'] : ['takeBreak', 'Break'];
  return `<button class="btn" data-act="${act}">${icon('pause', 18)} ${label}</button>`;
}

const endButton = logged => (logged
  ? '<button class="btn ink" data-act="finish">Finish</button>'
  : '<button class="btn ink" data-act="discard">Discard</button>');

/** Finish/Discard follows the sets typed in, without re-rendering (the keyboard stays open). */
function updateEndButton(training) {
  const button = document.querySelector('.dock [data-act="finish"], .dock [data-act="discard"]');
  const logged = training.items.some(item => item.kind === 'exercise' && loggedSets(item).length);
  if (button && (button.dataset.act === 'finish') !== logged) button.outerHTML = endButton(logged);
}

export function render(param) {
  shownId = param || null;
  const training = shown();
  if (!training) {
    return param ? `${topBar('Training', backTo('#/'))}<p class="mute">This training is not available.</p>`
      : `${topBar('Training')}<p class="mute">No training in progress.</p><button class="btn ink" data-start>${icon('play', 18)} Start training</button>`;
  }

  // Between two exercises without a break: a faint button to add one.
  const addBreak = k => `<button class="addbrk" data-act="addBreak" data-k="${k}">${icon('pause', 14)} Add break</button>`;
  const items = training.items.map((item, k) => (item.kind === 'break' ? breakCard(item, k)
    : (training.items[k - 1]?.kind === 'exercise' ? addBreak(k) : '') + exerciseCard(training, item, k)));
  const live = training.end === null;
  const end = !live ? fmtTimeInput(training.end) : plannedEnd?.trainingId === training.clientId ? fmtTimeInput(plannedEnd.ms) : '';
  const logged = training.items.some(item => item.kind === 'exercise' && loggedSets(item).length);
  const dock = live
    ? `<div class="dock">
      <button class="btn" data-act="addExercise">${icon('plus', 24)} Exercise</button>
      ${breakButton(training)}
      ${endButton(logged)}
    </div>`
    : `<div class="dock one">
      <button class="btn" data-act="addExercise">${icon('plus', 24)} Exercise</button>
    </div>`;

  const { text, cls } = syncLabel(training);
  const sync = `<span class="sync ${cls}" data-sync="${training.clientId}">${text}</span>`;
  return `${live ? topBar('Training', null, sync) : topBar(`Edit · ${fmtDay(training.start)}`, backTo(`#/trainings/${keyOf(training)}`), sync)}
    ${live ? '' : prevWeekBox(training)}
    <div class="clock">
      ${live ? `<span class="num">${timer(training.start)}</span>` : ''}
      <div class="times">
        <label>Start<input type="time" data-field="start" value="${fmtTimeInput(training.start)}"></label>
        <label>End<input type="time" data-field="end" value="${end}"></label>
      </div>
      <textarea class="note grow" rows="1" data-field="trainingNote" placeholder="Training note" maxlength="1000">${esc(training.note ?? '')}</textarea>
    </div>
    ${items.join('') || '<div class="card empty">Add your first exercise to get going.</div>'}
    ${upNext(training)}
    ${dock}`;
}

/** A finished training: its sets can count towards the goals of the week before. */
function prevWeekBox(training) {
  const week = isoWeek(addDays(startOfWeek(new Date(training.start)), -7));
  return `<label class="pwbox"><input type="checkbox" data-field="prevWeek"${training.prevWeek ? ' checked' : ''}>
      <span>Counts for last week<small>Its sets count towards the goals of week ${week}</small></span></label>`;
}

/** Leaving the edit screen of a finished training (every change is already saved): exercises left without sets go. */
export function leave() {
  const training = shown();
  if (!training || training.end === null) return;
  if (training.items.some(item => item.kind === 'exercise' && !loggedSets(item).length)) dropEmptyExercises(training);
}

// Holding a row's number and dragging onto ▲ or ▼ moves the row (js/ui/mover.js).
// Rows change in place as sets are typed, so the ways are worked out on holding.
document.addEventListener('movestart', ev => {
  const el = ev.target.closest?.('.ex [data-act="cycle"]');
  const item = el && itemOf(el);
  if (item) el.dataset.move = moveWays(item, Number(el.dataset.i));
});
document.addEventListener('move', ev => {
  const el = ev.target.closest?.('.ex [data-act="cycle"]');
  const item = el && itemOf(el);
  if (!item) return;
  moveRow(item, Number(el.dataset.i), ev.detail.by);
  refresh();
});

/** A plan name too long for its button fades out at the end. */
export function mount(root) {
  const name = root.querySelector('.uh .pname');
  name?.classList.toggle('fade', name.scrollWidth > name.clientWidth);
}

/**
 * Removes a set and its row. This runs as the field is left, usually by
 * tapping the next field: re-rendering the screen then would replace that
 * field before it gets the focus, and the keyboard would type into nothing.
 * So the row goes in place, and the rows below move up one.
 */
function dropSet(item, set, el) {
  const i = Number(el.dataset.i);
  if (removeSet(item, set) || !item.sets.length) {
    // The break is back, or the exercise has no sets left: the screen changes
    // more than a row, so it is drawn again once the next field has the focus.
    redrawAfterLeaving();
    return;
  }
  const k = el.dataset.k;
  const ex = el.closest('.ex');
  el.closest('.set').remove();
  for (const row of ex.querySelectorAll('.set')) {
    const at = Number(row.querySelector('[data-i]')?.dataset.i);
    if (!(at > i)) continue;
    row.querySelectorAll('[data-i]').forEach(x => { x.dataset.i = at - 1; });
  }
  // Set numbers below may change (a set that continued the removed one).
  for (const row of ex.querySelectorAll('.set')) {
    const at = Number(row.querySelector('[data-i]')?.dataset.i);
    if (at >= 0 && at < item.sets.length) row.querySelector('.i').outerHTML = numberOnly(item, k, at);
  }
  updateEndButton(shown());
}

/** After a field is left: once the next field has the focus, so the redraw keeps it. */
const redrawAfterLeaving = () => setTimeout(refreshKeepingFocus, 0);

/** Draws the screen again, keeping the focus in the same field (found by exercise, row and field). */
function refreshKeepingFocus() {
  const el = document.activeElement;
  const key = el?.dataset?.field && el.closest('#app') ? ['k', 'i', 'field'].map(a => el.dataset[a]) : null;
  refresh();
  if (!key) return;
  const [k, i, field] = key;
  const sel = `[data-field="${field}"]${k === undefined ? '' : `[data-k="${k}"]`}${i === undefined ? '' : `[data-i="${i}"]`}`;
  document.querySelector(`#app ${sel}`)?.focus();
}

/** The number cell of row i, taken from a freshly rendered row. */
function numberOnly(item, k, i) {
  const tmp = document.createElement('div');
  tmp.innerHTML = setRow(shown(), item, k, i);
  return tmp.querySelector('.i').outerHTML;
}

function editSet(item, el) {
  const i = Number(el.dataset.i);
  const row = el.closest('.set');
  let set = item.sets[i];

  // Rows change in place, without re-rendering, so the keyboard stays open.
  if (!set) {
    if (!el.value.trim()) return;
    set = addSet(item);
    const k = el.dataset.k;
    let at = i;
    const running = shown().items.findIndex(isRunningBreak);
    const waited = item.start === null;
    if (logSet(shown(), item, set)) {
      // The break becomes the row above; this row and the ones after move down one.
      row.insertAdjacentHTML('beforebegin', setRow(shown(), item, k, i));
      at = i + 1;
      row.querySelectorAll('[data-i]').forEach(x => { x.dataset.i = at; });
      [...document.querySelectorAll('.brk')].at(-1)?.remove();
      const times = el.closest('.ex').querySelector('.extimes');
      if (times) times.outerHTML = timesRow(shown(), item, k); // the exercise runs again
      const button = document.querySelector('.dock [data-act="endBreak"], .dock [data-act="resumeBreak"]');
      if (button) button.outerHTML = breakButton(shown());
    } else if (running >= 0 && !isRunningBreak(shown().items[running])) {
      // The set ended the break: its card shows its length, and the exercise (if it waited) its times.
      document.querySelectorAll('.ex, .brk')[running].outerHTML = breakCard(shown().items[running], running);
      const times = el.closest('.ex').querySelector('.extimes');
      if (times && waited) times.outerHTML = timesRow(shown(), item, el.dataset.k);
      const button = document.querySelector('.dock [data-act="endBreak"]');
      if (button) button.outerHTML = breakButton(shown());
    }
    row.querySelector('.i').outerHTML = numberOnly(item, k, at);
    row.insertAdjacentHTML('afterend', setRow(shown(), item, k, at + 1));
    el.closest('.ex').querySelector('[data-act="remove"]')?.remove();
  }

  let n = 'duration' in el.dataset ? parseDuration(el.value) : parseNumber(el.value);
  if ('zeroClears' in el.dataset) n = zeroClears(n); // 0 reps / 0 kg is an empty field (js/steps.js)
  if (el.dataset.field === 'value') set.value = n === null ? null : Math.round(n);
  else set.weight = n;
  // A weight without reps would not count as a set: take the reps shown as the hint.
  const reps = row.querySelector('[data-field="value"]');
  if (el.dataset.field === 'weight' && set.weight !== null && set.value === null && reps?.dataset.fill) {
    set.value = Number(reps.dataset.fill);
    reps.value = 'duration' in reps.dataset ? fmtSeconds(set.value) : reps.dataset.fill;
  }

  if (!set.isBreak && set.value === null && set.weight === null && set === item.sets.at(-1)) {
    // The emptied last set becomes the empty row again.
    if (removeSet(item, set)) {
      refresh(); // its break is back
      document.querySelector(`input[data-k="${el.dataset.k}"][data-i="${item.sets.length}"][data-field="${el.dataset.field}"]`)?.focus();
      return;
    }
    row.nextElementSibling.remove();
    row.querySelector('.i').outerHTML = '<span class="num i"></span>';
  } else {
    saveSet(item, set);
  }
  updateEndButton(shown());
}

export function input(el) {
  if (el.dataset.field === 'trainingNote') {
    const training = shown();
    training.note = el.value;
    saveTrainingNote(training);
    return;
  }
  const item = itemOf(el);
  if (!item) return;
  const field = el.dataset.field;
  if (field === 'note') {
    item.note = el.value;
    saveItem(item);
  } else if (field === 'breakTime') {
    item.breakSeconds = parseDuration(el.value) ?? 0;
    saveItem(item);
  } else if (field === 'value' || field === 'weight') {
    editSet(item, el);
  }
}

export function change(el) {
  const training = shown();
  const field = el.dataset.field;
  if (field === 'prevWeek') return setPrevWeek(training, el.checked);

  if (field === 'start' && el.value) {
    const start = withTime(training.start, el.value);
    if (start > Date.now()) return toast('The start time cannot be in the future.');
    if (training.end !== null && start > training.end) return toast('The start cannot be after the end.');
    training.start = start;
    saveStart(training);
    redrawAfterLeaving();
  } else if (field === 'end' && training.end !== null) {
    if (!el.value) return redrawAfterLeaving(); // a finished training keeps an end time
    const end = withTime(training.start, el.value);
    if (end < training.start) return toast('The end cannot be before the start.');
    training.end = end;
    saveEnd(training);
  } else if (field === 'end') {
    plannedEnd = el.value ? { trainingId: training.clientId, ms: withTime(training.start, el.value) } : null;
  } else if (field === 'exStart' || field === 'exEnd') {
    const item = itemOf(el);
    if (item?.kind !== 'exercise') return; // a stray event from a row that was just re-rendered
    const current = field === 'exStart' ? item.start : item.end;
    if ((current === null ? '' : fmtTimeInput(current)) === el.value) return; // same minute: keep the seconds
    const ms = el.value ? withTime(training.start, el.value) : null;
    const start = field === 'exStart' ? ms : item.start;
    const end = field === 'exEnd' ? ms : item.end;
    if (start !== null && end !== null && end < start) {
      toast('The end cannot be before the start.');
    } else {
      Object.assign(item, { start, end });
      saveItem(item);
    }
    redrawAfterLeaving();
  } else if (field === 'breakTime' && !(parseDuration(el.value) > 0)) {
    // A break set to 0:00 (or left empty) is removed.
    const item = itemOf(el);
    if (item?.kind !== 'break') return; // a stray event from a row that was just re-rendered
    removeItem(training, item);
    redrawAfterLeaving();
  } else if (field === 'note' && !el.value.trim()) {
    const item = itemOf(el);
    item.note = null;
    saveItem(item);
    redrawAfterLeaving();
  } else if (field === 'value' || field === 'weight') {
    const item = itemOf(el);
    const set = item.sets[Number(el.dataset.i)];
    // A break set to 0 (or emptied) is removed, and so is a set with neither reps nor weight.
    if (set && (set.isBreak ? !(set.value > 0) : set.value === null && set.weight === null)) dropSet(item, set, el);
  }
}

/** Shows the card just added (exercise or break) in the middle of the screen, above Up next and the buttons. */
const scrollToNewest = () => [...document.querySelectorAll('.ex, .brk')].at(-1)?.scrollIntoView({ block: 'center' });

export const actions = {
  async addExercise() {
    const exerciseId = await pickExercise();
    if (exerciseId === null) return;
    addExercise(shown(), exerciseId);
    refresh();
    scrollToNewest();
  },
  /** Another exercise in place of this one; its sets stay as they are. */
  async swap(el) {
    const item = itemOf(el);
    const exerciseId = await pickSwap(exerciseById(item.exerciseId));
    if (exerciseId === null || exerciseId === item.exerciseId) return;
    item.exerciseId = exerciseId;
    saveItem(item);
    refresh();
  },
  async plan() {
    const training = shown();
    const planId = await pickPlan(training);
    if (planId === undefined || planId === training.planId) return;
    setTrainingPlan(training, planId);
    refresh();
  },
  async planAdd(el) {
    addExercise(shown(), Number(el.dataset.id));
    refresh();
    scrollToNewest();
  },
  async takeBreak() {
    startBreak(shown());
    refresh();
    scrollToNewest();
  },
  endBreak() {
    endBreaks(shown());
    refresh();
  },
  resumeBreak() {
    resumeBreak(shown());
    refresh();
  },
  addBreak(el) {
    const k = Number(el.dataset.k);
    addBreakAt(shown(), k);
    refresh();
    const input = document.querySelector(`.brmin[data-k="${k}"]`);
    input?.focus();
    input?.select();
  },
  note(el) {
    const item = itemOf(el);
    if (item.note === null) {
      item.note = '';
      refresh();
      $(`.note[data-k="${el.dataset.k}"]`)?.focus();
    } else if (!item.note.trim()) {
      item.note = null;
      saveItem(item);
      refresh();
    }
  },
  cycle(el) {
    const item = itemOf(el);
    if (!item?.sets[Number(el.dataset.i)]) return;
    cycleRow(item, Number(el.dataset.i));
    refresh();
  },
  remove(el) {
    removeItem(shown(), itemOf(el));
    refresh();
  },
  /** A training without any logged set is hidden instead of finished. */
  async discard() {
    const ok = await confirmDialog({ title: 'Discard this training?', text: 'Nothing was logged, so it will not be kept.', ok: 'Discard' });
    if (!ok) return;
    archiveTraining(shown());
    plannedEnd = null;
    go('#/');
  },
  async finish() {
    const training = shown();
    const end = plannedEnd?.trainingId === training.clientId ? plannedEnd.ms : Date.now();
    const ok = await confirmDialog({
      title: 'Finish training?',
      text: `The end time is set to ${fmtTime(end)}. You can resume it from History.`,
      ok: 'Finish',
    });
    if (!ok) return;
    finishTraining(training, end);
    plannedEnd = null;
    go(`#/trainings/${keyOf(training)}`);
  },
};
