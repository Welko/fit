import { $, esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtTime, fmtTimeInput, parseNumber, withTime } from '../format.js';
import { currentTraining, exerciseById } from '../data/state.js';
import {
  addExercise, addSet, endBreaks, finishTraining, isRunningBreak, setNumbers,
  removeItem, removeSet, saveItem, saveSet, saveStart, saveTrainingNote, startBreak,
} from '../data/trainings.js';
import { previousSets } from '../stats.js';
import { categoryChip, thumb, timer, topBar } from '../ui/parts.js';
import { confirmDialog } from '../ui/dialog.js';
import { pickExercise } from '../ui/exercise-grid.js';
import { toast } from '../ui/toast.js';
import { go, refresh } from '../router.js';

// Every exercise shows its sets plus one empty row. Typing into the empty
// row turns it into a set and adds a new empty row below. Tapping a set's
// number (not the first) marks it as continuing the set before: it loses its number.

let plannedEnd = null; // { trainingId, ms }: end time typed in before finishing

const itemOf = el => currentTraining()?.items[Number(el.dataset.k)];

function noteButton(item, k) {
  return `<button class="ic${item.note !== null ? ' on' : ''}" data-act="note" data-k="${k}" aria-label="Note">${icon('note')}</button>`;
}

function noteInput(item, k) {
  if (item.note === null) return '';
  return `<input class="note" data-k="${k}" data-field="note" value="${esc(item.note)}" placeholder="Short note" maxlength="500">`;
}

function setRow(training, item, k, i) {
  const exercise = exerciseById(item.exerciseId);
  const unit = exercise.measure === 'time' ? 's' : 'reps';
  const hints = previousSets(exercise.id, training.id);
  const hint = hints[i] ?? hints.at(-1);
  const set = item.sets[i];
  const number = set ? setNumbers(item.sets)[i] ?? '' : '';
  const field = name => `data-k="${k}" data-i="${i}" data-field="${name}"`;
  const numberCell = set && i > 0
    ? `<button class="num i" data-act="continues" data-k="${k}" data-i="${i}" aria-pressed="${set.continues}" aria-label="Continues the set before">${number}</button>`
    : `<span class="num i">${number}</span>`;
  return `<div class="set">
    ${numberCell}
    <input inputmode="numeric" ${field('value')} value="${set?.value ?? ''}" placeholder="${hint?.value ?? ''}" aria-label="Set ${i + 1} ${unit}">
    <span class="u">${unit}</span>
    <input inputmode="decimal" ${field('weight')} value="${set?.weight ?? ''}" placeholder="${hint?.weight ?? ''}" aria-label="Set ${i + 1} weight">
    <span class="u">kg</span>
  </div>`;
}

function exerciseCard(training, item, k) {
  const exercise = exerciseById(item.exerciseId);
  const rows = Array.from({ length: item.sets.length + 1 }, (_, i) => setRow(training, item, k, i));
  const removeButton = item.sets.length
    ? ''
    : `<button class="ic" data-act="remove" data-k="${k}" aria-label="Remove exercise">${icon('x')}</button>`;
  return `<div class="ex">
    <div class="ex-h">
      ${thumb(exercise)}
      <div class="meta"><div class="name">${esc(exercise.name)}</div>${categoryChip(exercise.categoryId)}</div>
      ${noteButton(item, k)}${removeButton}
    </div>
    ${noteInput(item, k)}
    <div class="sets">${rows.join('')}</div>
  </div>`;
}

function breakCard(item, k) {
  const duration = isRunningBreak(item)
    ? `<span class="num">${timer(item.breakStartedAt)}</span><button class="btn ink" data-act="endBreak">End</button>`
    : `<input class="brmin" inputmode="numeric" data-k="${k}" data-field="minutes" value="${Math.round(item.breakSeconds / 60)}" aria-label="Break minutes"><span class="u">min</span>`;
  return `<div class="brk">
    <div class="ex-h">${icon('pause')}<div class="meta name">Break</div>${duration}${noteButton(item, k)}</div>
    ${noteInput(item, k)}
  </div>`;
}

export function render() {
  const training = currentTraining();
  if (!training) return `${topBar('Training')}<p class="mute">No training in progress.</p>`;

  const items = training.items.map((item, k) => (item.kind === 'break' ? breakCard(item, k) : exerciseCard(training, item, k)));
  const end = plannedEnd?.trainingId === training.id ? fmtTimeInput(plannedEnd.ms) : '';
  const breakRunning = training.items.some(isRunningBreak);

  return `${topBar('Training')}
    <div class="clock">
      <span class="num">${timer(training.start)}</span>
      <div class="times">
        <label>Start<input type="time" data-field="start" value="${fmtTimeInput(training.start)}"></label>
        <label>End<input type="time" data-field="end" value="${end}"></label>
      </div>
      <input class="note" data-field="trainingNote" value="${esc(training.note ?? '')}" placeholder="Training note" maxlength="1000">
    </div>
    ${items.join('') || '<div class="card empty">Add your first exercise to get going.</div>'}
    <div class="dock">
      <button class="btn" data-act="addExercise">${icon('plus', 24)} Exercise</button>
      <button class="btn" data-act="takeBreak" ${breakRunning ? 'disabled' : ''}>${icon('pause', 18)} Break</button>
      <button class="btn ink" data-act="finish">Finish</button>
    </div>`;
}

/** The number cell of row i, taken from a freshly rendered row. */
function numberOnly(item, k, i) {
  const tmp = document.createElement('div');
  tmp.innerHTML = setRow(currentTraining(), item, k, i);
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
    row.querySelector('.i').outerHTML = numberOnly(item, el.dataset.k, i);
    row.insertAdjacentHTML('afterend', setRow(currentTraining(), item, el.dataset.k, i + 1));
    el.closest('.ex').querySelector('[data-act="remove"]')?.remove();
  }

  const n = parseNumber(el.value);
  if (el.dataset.field === 'value') set.value = n === null ? null : Math.round(n);
  else set.weight = n;

  if (set.value === null && set.weight === null && set === item.sets.at(-1)) {
    // The emptied last set becomes the empty row again.
    removeSet(item, set);
    row.nextElementSibling.remove();
    row.querySelector('.i').outerHTML = '<span class="num i"></span>';
  } else {
    saveSet(item, set);
  }
}

export function input(el) {
  if (el.dataset.field === 'trainingNote') {
    const training = currentTraining();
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
  } else if (field === 'minutes') {
    item.breakSeconds = Math.round((parseNumber(el.value) ?? 0) * 60);
    saveItem(item);
  } else if (field === 'value' || field === 'weight') {
    editSet(item, el);
  }
}

export function change(el) {
  const training = currentTraining();
  const field = el.dataset.field;

  if (field === 'start' && el.value) {
    const start = withTime(training.start, el.value);
    if (start > Date.now()) return toast('The start time cannot be in the future.');
    training.start = start;
    saveStart(training);
    refresh();
  } else if (field === 'end') {
    plannedEnd = el.value ? { trainingId: training.id, ms: withTime(training.start, el.value) } : null;
  } else if (field === 'note' && !el.value.trim()) {
    const item = itemOf(el);
    item.note = null;
    saveItem(item);
    refresh();
  } else if (field === 'value' || field === 'weight') {
    const item = itemOf(el);
    const set = item.sets[Number(el.dataset.i)];
    if (set && set.value === null && set.weight === null) {
      removeSet(item, set);
      refresh();
    }
  }
}

const scrollToBottom = () => window.scrollTo(0, document.body.scrollHeight);

export const actions = {
  async addExercise() {
    const exerciseId = await pickExercise();
    if (exerciseId === null) return;
    await addExercise(currentTraining(), exerciseId);
    refresh();
    scrollToBottom();
  },
  async takeBreak() {
    await startBreak(currentTraining());
    refresh();
    scrollToBottom();
  },
  endBreak() {
    endBreaks(currentTraining());
    refresh();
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
  continues(el) {
    const item = itemOf(el);
    const set = item.sets[Number(el.dataset.i)];
    if (!set) return;
    set.continues = !set.continues;
    saveSet(item, set);
    refresh();
  },
  remove(el) {
    removeItem(currentTraining(), itemOf(el));
    refresh();
  },
  async finish() {
    const training = currentTraining();
    const end = plannedEnd?.trainingId === training.id ? plannedEnd.ms : Date.now();
    const ok = await confirmDialog({
      title: 'Finish training?',
      text: `The end time is set to ${fmtTime(end)}. You can resume it from History.`,
      ok: 'Finish',
    });
    if (!ok) return;
    await finishTraining(training, end);
    plannedEnd = null;
    go(`#/trainings/${training.id}`);
  },
};
