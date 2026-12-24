// Trainings change in memory and are then handed to sync.js, which saves them
// on the phone at once and on the server as soon as it can. Nothing here
// waits for the network, so everything works the same offline.
import { state } from './state.js';
import { changed, newId } from './sync.js';

const nextPosition = list => Math.max(0, ...list.map(x => x.position)) + 1;
// A break keeps its start time when it ends, so it can be resumed: running
// breaks have no length yet. (Older breaks have only a length.)
export const isRunningBreak = item => item.kind === 'break' && item.breakSeconds === null;
/** An exercise that has started and has no end time yet. */
export const isRunningExercise = item => item.kind === 'exercise' && item.start !== null && item.end === null;
// An exercise's rows are sets, sets continuing the one before (e.g. the weight
// changed mid-set) and breaks between sets (value = seconds; the weight typed
// before switching to a break is kept, so switching back restores it).
/** Real sets with a value: what counts, and what later trainings show as hints. */
export const loggedSets = item => item.sets.filter(set => set.value !== null && !set.isBreak);
/** Rows worth keeping: sets and breaks with a value. */
export const filledRows = item => item.sets.filter(set => set.value !== null);

/** Set numbers for a list of rows; null for a break or a set that continues the one before. */
export function setNumbers(sets) {
  let n = 0;
  return sets.map((set, i) => (set.isBreak || (i > 0 && set.continues) ? null : ++n));
}

/** Moves row i of an exercise one up (by = -1) or down (by = 1). The first row never continues a set before it. */
export function moveRow(item, i, by) {
  const j = i + by;
  if (j < 0 || j >= item.sets.length || !item.sets[i]) return;
  [item.sets[i], item.sets[j]] = [item.sets[j], item.sets[i]];
  if (item.sets[0].continues) item.sets[0].continues = false;
  for (const set of [item.sets[i], item.sets[j]]) delete set.fromBreak;
  saveSet(item);
}

/** Tapping a row's number: set → continues the set before (not the first row) → break → set. */
export function cycleRow(item, i) {
  const set = item.sets[i];
  if (set.isBreak) set.isBreak = false;
  else if (!set.continues && i > 0) set.continues = true;
  else Object.assign(set, { continues: false, isBreak: true });
  delete set.fromBreak;
  saveSet(item);
}

const trainingOf = item => state.trainings.find(t => t.items.includes(item));

// Trainings

/** Starts a training at once, also without a connection. */
export function startTraining() {
  const training = { id: null, clientId: newId(), revision: 0, start: Date.now(), end: null, note: null, planId: null, archived: false, items: [] };
  state.trainings = [training, ...state.trainings];
  changed(training);
  return training;
}

export const saveTrainingNote = training => changed(training);

/** A finished training's sets count towards the goals of the week before (or not). */
export function setPrevWeek(training, on) {
  training.prevWeek = on;
  changed(training);
}
export const saveStart = training => changed(training);
/** The end time of a finished training, edited later. */
export const saveEnd = training => changed(training);

export function setTrainingPlan(training, planId) {
  training.planId = planId;
  changed(training);
}

/** Forgets rows without reps and exercises without sets. */
export function dropEmptyExercises(training) {
  for (const item of training.items) item.sets = filledRows(item);
  training.items = training.items.filter(item => item.kind !== 'exercise' || loggedSets(item).length);
  changed(training);
}

/** Ends running breaks and exercises, drops exercises without sets and stores the end time. */
export function finishTraining(training, end) {
  const ended = Math.max(end, training.start);
  endBreaks(training);
  endExercises(training, ended);
  training.end = ended;
  dropEmptyExercises(training);
}

export function resumeTraining(training) {
  training.end = null;
  changed(training);
}

/** Hides the training. Only the admin can delete it. */
export function archiveTraining(training) {
  training.archived = true;
  training.end ??= Date.now();
  state.trainings = state.trainings.filter(t => t !== training);
  changed(training);
}

// Items: exercises and breaks

/** Adds an item at the end, or at index `at`. */
function addItem(training, fields, at = training.items.length) {
  const item = {
    id: null, clientId: newId(), position: nextPosition(training.items), kind: 'exercise', exerciseId: null, breakSeconds: null,
    breakStartedAt: null, start: null, end: null, note: null, sets: [], ...fields,
  };
  training.items.splice(at, 0, item);
  changed(training);
  return item;
}

/**
 * In a training in progress, a new exercise starts now and ends the one
 * before (unless that one already has an end time). During a break it waits
 * instead: the break goes on, and the exercise starts with its first set
 * (logSet). Exercises added to a finished training get no times.
 */
export function addExercise(training, exerciseId) {
  if (training.end !== null || training.items.some(isRunningBreak)) return addItem(training, { exerciseId });
  const now = Date.now();
  endExercises(training, now);
  return addItem(training, { exerciseId, start: now });
}

/** A break also ends the running exercise. */
export function startBreak(training) {
  const now = Date.now();
  endExercises(training, now);
  return addItem(training, { kind: 'break', breakStartedAt: now });
}

function endExercises(training, ms) {
  for (const item of training.items.filter(isRunningExercise)) item.end = Math.max(ms, item.start);
}

export function endBreaks(training) {
  const running = training.items.filter(isRunningBreak);
  for (const item of running) {
    item.breakSeconds = Math.round((Date.now() - item.breakStartedAt) / 1000);
  }
  if (running.length) changed(training);
}

/** The ended break at the end of the training (past exercises waiting after it), which can be resumed. */
export function lastEndedBreak(training) {
  const last = training.items[lastBreakAt(training)];
  return last && !isRunningBreak(last) ? last : null;
}

/** Runs the last break again from its start, as if it had never ended. */
export function resumeBreak(training) {
  const item = lastEndedBreak(training);
  if (!item) return;
  item.breakStartedAt ??= Date.now() - item.breakSeconds * 1000;
  item.breakSeconds = null;
  changed(training);
}

/**
 * A break is the rest before the next set. While the training's last item is
 * a break (running or ended: no set was logged since), a new set in an
 * exercise already in the training takes that break with it: the break
 * becomes a rest row right before the set. That is also so when the set goes
 * to an earlier exercise (chin-ups, lateral raise, break, chin-ups again: the
 * rest sits between the chin-ups). A new exercise keeps the break as a card
 * before it (addExercise). Needs another set in that exercise already, and no
 * note on the break. Returns true if it did.
 */
export function takeBreakAsRest(training, item, set) {
  const k = lastBreakAt(training);
  const brk = training.items[k];
  if (!brk || brk.note || !training.items.includes(item) || !loggedSets(item).some(s => s !== set)) return false;
  const seconds = isRunningBreak(brk) ? Math.round((Date.now() - brk.breakStartedAt) / 1000) : brk.breakSeconds;
  const row = { id: null, clientId: newId(), position: 0, value: seconds, weight: null, continues: false, isBreak: true };
  item.sets.splice(item.sets.indexOf(set), 0, row);
  training.items.splice(k, 1);
  const reopened = training.end === null && training.items[k - 1] === item && item.end !== null;
  if (reopened) item.end = null; // the exercise right before the break goes on
  // put back if this new set is emptied again (removeSet)
  // (by id: the training is copied when saved on the phone and opened again)
  Object.assign(set, { fromBreak: brk, breakRow: row.clientId, breakAfter: training.items[k - 1]?.clientId ?? null, reopened });
  changed(training);
  return true;
}

/** An exercise added during a break, with nothing logged yet (addExercise). */
const isWaiting = (training, item) => training.end === null && item.kind === 'exercise' && item.start === null && !loggedSets(item).length;

/** Index of the training's last item if it is a break (past exercises waiting after it), else -1. */
function lastBreakAt(training) {
  let k = training.items.length - 1;
  while (k >= 0 && isWaiting(training, training.items[k])) k--;
  return training.items[k]?.kind === 'break' ? k : -1;
}

/**
 * A set just logged in a training in progress: it takes the last break as its
 * rest (takeBreakAsRest), or else ends a running break; an exercise waiting
 * since the break starts now. Returns true if the break became a rest row.
 */
export function logSet(training, item, set) {
  if (takeBreakAsRest(training, item, set)) return true;
  if (training.end !== null) return false;
  endBreaks(training);
  if (item.kind === 'exercise' && item.start === null) {
    const now = Date.now();
    endExercises(training, now);
    item.start = now;
    changed(training);
  }
  return false;
}

/** A break between two exercises, added afterwards: as long as the gap between them, else a minute. */
export function addBreakAt(training, k) {
  const before = training.items[k - 1], after = training.items[k];
  const gap = before?.end != null && after?.start != null ? Math.round((after.start - before.end) / 1000) : 0;
  return addItem(training, { kind: 'break', breakSeconds: gap > 0 ? gap : 60, breakStartedAt: before?.end ?? null }, k);
}

/** Older phones kept a rest on the set after it (set.rest): it becomes a break row. */
export function restsToRows(training) {
  for (const item of training.items) {
    item.sets = item.sets.flatMap(set => {
      const { rest, ...row } = set;
      row.isBreak ??= false;
      return rest == null ? [row] : [{ id: null, position: 0, value: rest, weight: null, continues: false, isBreak: true }, row];
    });
  }
  return training;
}

/** Saves an item's note, times or break length. */
export function saveItem(item) {
  const training = trainingOf(item);
  if (training) changed(training);
}

export function removeItem(training, item) {
  training.items = training.items.filter(i => i !== item);
  changed(training);
}

// Sets. Rows without reps or seconds are not sent to the server.

export function addSet(item) {
  const set = { id: null, clientId: newId(), position: nextPosition(item.sets), value: null, weight: null, continues: false, isBreak: false };
  item.sets.push(set);
  return set;
}

export function saveSet(item) {
  const training = trainingOf(item);
  if (training) changed(training);
}

/**
 * Returns true if the set had just taken a break, which is put back at the end
 * of the training (if nothing was added after it meanwhile). The set remembers that break only in memory; after the app
 * was opened again (or the training reloaded), a training in progress whose
 * last exercise now ends with a break row gets that row back as its break,
 * running on from its length (see takeBreakAsRest).
 */
export function removeSet(item, set) {
  const wasLast = item.sets.at(-1) === set;
  item.sets = item.sets.filter(s => s !== set);
  const training = trainingOf(item);
  const isLastItem = training?.items.at(-1) === item;
  let restore = false;
  const after = set.fromBreak ? training.items.findIndex(i => i.clientId === set.breakAfter) : -1;
  if (set.fromBreak && (after >= 0 || set.breakAfter === null)
    && training.items.slice(after + 1).every(i => i !== item && isWaiting(training, i))) {
    // Nothing was logged after it: the break goes back where it was.
    restore = true;
    item.sets = item.sets.filter(s => s.clientId !== (set.breakRow?.clientId ?? set.breakRow));
    training.items.splice(after + 1, 0, set.fromBreak);
    if (set.reopened && training.end === null) item.end = set.fromBreak.breakStartedAt ?? item.end;
  } else if (isLastItem && wasLast && !set.isBreak && training.end === null && item.sets.at(-1)?.isBreak && item.sets.length > 1) {
    restore = true;
    const row = item.sets.pop();
    const start = Date.now() - (row.value ?? 0) * 1000;
    item.end = start;
    training.items.push({
      id: null, clientId: newId(), position: nextPosition(training.items), kind: 'break', exerciseId: null, breakSeconds: null,
      breakStartedAt: start, start: null, end: null, note: null, sets: [],
    });
  }
  saveSet(item);
  return restore;
}
