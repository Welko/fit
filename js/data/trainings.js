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
export const loggedSets = item => item.sets.filter(set => set.value !== null);

/** Set numbers for a list of sets; null for a set that continues the one before. */
export function setNumbers(sets) {
  let n = 0;
  return sets.map((set, i) => (i > 0 && set.continues ? null : ++n));
}

const trainingOf = item => state.trainings.find(t => t.items.includes(item));

// Trainings

/** Starts a training at once, also without a connection. */
export function startTraining() {
  const training = { id: null, clientId: newId(), start: Date.now(), end: null, note: null, planId: null, archived: false, items: [] };
  state.trainings = [training, ...state.trainings];
  changed(training);
  return training;
}

export const saveTrainingNote = training => changed(training);
export const saveStart = training => changed(training);
/** The end time of a finished training, edited later. */
export const saveEnd = training => changed(training);

export function setTrainingPlan(training, planId) {
  training.planId = planId;
  changed(training);
}

/** Forgets rows without reps and exercises without sets. */
export function dropEmptyExercises(training) {
  for (const item of training.items) item.sets = loggedSets(item);
  training.items = training.items.filter(item => item.kind !== 'exercise' || item.sets.length);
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

function addItem(training, fields) {
  const item = {
    id: null, position: nextPosition(training.items), kind: 'exercise', exerciseId: null, breakSeconds: null,
    breakStartedAt: null, start: null, end: null, note: null, sets: [], ...fields,
  };
  training.items.push(item);
  changed(training);
  return item;
}

/**
 * In a training in progress, a new exercise starts now and ends the one
 * before (unless that one already has an end time). Exercises added to a
 * finished training get no times.
 */
export function addExercise(training, exerciseId) {
  endBreaks(training);
  if (training.end !== null) return addItem(training, { exerciseId });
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

/** The ended break at the end of the training, which can be resumed. */
export function lastEndedBreak(training) {
  const last = training.items.at(-1);
  return last?.kind === 'break' && !isRunningBreak(last) ? last : null;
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
 * A new set typed into the exercise just before the training's last break
 * takes that break as its rest: the break moves in between the sets.
 * Returns true if it did.
 */
export function takeBreakAsRest(training, item, set) {
  const k = training.items.indexOf(item);
  const brk = training.items[k + 1];
  if (brk?.kind !== 'break' || k + 2 !== training.items.length || brk.note || !loggedSets(item).some(s => s !== set)) return false;
  set.fromBreak = brk; // put back if this new set is emptied again
  set.rest = isRunningBreak(brk) ? Math.round((Date.now() - brk.breakStartedAt) / 1000) : brk.breakSeconds;
  training.items.splice(k + 1, 1);
  if (training.end === null) item.end = null; // the exercise goes on
  changed(training);
  return true;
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
  const set = { id: null, position: nextPosition(item.sets), value: null, weight: null, continues: false, rest: null };
  item.sets.push(set);
  return set;
}

export function saveSet(item) {
  const training = trainingOf(item);
  if (training) changed(training);
}

/** Returns true if the set had just taken a break, which is put back at the end of the training. */
export function removeSet(item, set) {
  item.sets = item.sets.filter(s => s !== set);
  const training = trainingOf(item);
  const restore = Boolean(set.fromBreak && training?.items.at(-1) === item);
  if (restore) {
    training.items.push(set.fromBreak);
    if (training.end === null) item.end = set.fromBreak.breakStartedAt ?? item.end;
  }
  saveSet(item);
  return restore;
}
