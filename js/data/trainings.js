import { db, must } from '../supabase.js';
import { state } from './state.js';
import { ITEM_COLUMNS, TRAINING_COLUMNS, toItem, toIso, toTraining } from './rows.js';
import { cancel, enqueue, flushSaves, saveLater } from './queue.js';

const UNIQUE_VIOLATION = '23505';

const nextPosition = list => Math.max(0, ...list.map(x => x.position)) + 1;
export const isRunningBreak = item => item.kind === 'break' && item.breakStartedAt !== null;
/** An exercise that has started and has no end time yet. */
export const isRunningExercise = item => item.kind === 'exercise' && item.start !== null && item.end === null;
export const loggedSets = item => item.sets.filter(set => set.value !== null);

/** Set numbers for a list of sets; null for a set that continues the one before. */
export function setNumbers(sets) {
  let n = 0;
  return sets.map((set, i) => (i > 0 && set.continues ? null : ++n));
}

// Trainings

// A new training shows at once; it gets its id when the database has stored it.
// Everything that writes to it first waits for that (see whenStored).
const storing = new WeakMap(); // training → promise of its insert

/** Resolves once the training has an id in the database. */
export const whenStored = training => storing.get(training) ?? Promise.resolve();

/**
 * Starts a training right away (returned synchronously) and stores it in the
 * background. If one is already running on another device, that one replaces it.
 */
export function startTraining() {
  const training = { id: null, start: Date.now(), end: null, note: null, planId: null, items: [] };
  state.trainings = [training, ...state.trainings];
  const stored = (async () => {
    const insert = await db.from('trainings').insert({ started_at: toIso(training.start) }).select(TRAINING_COLUMNS).single();
    const row = insert.error?.code === UNIQUE_VIOLATION
      ? must(await db.from('trainings').select(TRAINING_COLUMNS).is('ended_at', null).single())
      : must(insert);
    const saved = toTraining(row);
    Object.assign(training, saved, { items: [...saved.items, ...training.items] });
    state.trainings = [training, ...state.trainings.filter(t => t !== training && t.id !== training.id)];
  })();
  storing.set(training, stored);
  stored.catch(() => { state.trainings = state.trainings.filter(t => t !== training); });
  return { training, stored };
}

// The note gets its own save queue so it never replaces a pending start-time save.
const noteKeys = new WeakMap();
const noteKey = training => {
  if (!noteKeys.has(training)) noteKeys.set(training, {});
  return noteKeys.get(training);
};

export function saveTrainingNote(training) {
  const note = training.note?.trim() || null;
  saveLater(noteKey(training), async () => {
    await whenStored(training);
    must(await db.from('trainings').update({ note }).eq('id', training.id));
  });
}

export function saveStart(training) {
  saveLater(training, async () => {
    await whenStored(training);
    must(await db.from('trainings').update({ started_at: toIso(training.start) }).eq('id', training.id));
  });
}

/** Saves pending changes and deletes exercises without sets. */
export async function dropEmptyExercises(training) {
  await flushSaves();
  for (const item of training.items) item.sets = item.sets.filter(set => set.id !== null);
  const empty = training.items.filter(item => item.kind === 'exercise' && !item.sets.length);
  if (empty.length) must(await db.from('training_items').delete().in('id', empty.map(item => item.id)));
  training.items = training.items.filter(item => !empty.includes(item));
}

/** Ends running breaks and exercises, drops exercises without sets and stores the end time. */
export async function finishTraining(training, end) {
  const ended = Math.max(end, training.start);
  endBreaks(training);
  endExercises(training, ended);
  await whenStored(training);
  await dropEmptyExercises(training);
  must(await db.from('trainings').update({ ended_at: toIso(ended) }).eq('id', training.id));
  training.end = ended;
}

/** The end time of a finished training, edited later. */
export function saveEnd(training) {
  saveLater(training, async () => {
    must(await db.from('trainings').update({ ended_at: toIso(training.end) }).eq('id', training.id));
  });
}

export async function resumeTraining(training) {
  must(await db.from('trainings').update({ ended_at: null }).eq('id', training.id));
  training.end = null;
}

/** Hides the training. Only the admin can delete it. */
export async function archiveTraining(training) {
  await whenStored(training);
  await flushSaves();
  const ended = training.end ?? Date.now();
  must(await db.from('trainings').update({ archived: true, ended_at: toIso(ended) }).eq('id', training.id));
  state.trainings = state.trainings.filter(t => t !== training);
}

// Items: exercises and breaks

async function insertItem(training, fields) {
  await whenStored(training);
  const row = { training_id: training.id, position: nextPosition(training.items), ...fields };
  const item = toItem(must(await db.from('training_items').insert(row).select(ITEM_COLUMNS).single()));
  training.items.push(item);
  return item;
}

/**
 * In a training in progress, a new exercise starts now and ends the one
 * before (unless that one already has an end time). Exercises added to a
 * finished training get no times.
 */
export function addExercise(training, exerciseId) {
  endBreaks(training);
  if (training.end !== null) return insertItem(training, { kind: 'exercise', exercise_id: exerciseId });
  const now = Date.now();
  endExercises(training, now);
  return insertItem(training, { kind: 'exercise', exercise_id: exerciseId, started_at: toIso(now) });
}

/** A break also ends the running exercise. */
export function startBreak(training) {
  const now = Date.now();
  endExercises(training, now);
  return insertItem(training, { kind: 'break', break_started_at: toIso(now) });
}

function endExercises(training, ms) {
  for (const item of training.items.filter(isRunningExercise)) {
    item.end = Math.max(ms, item.start);
    saveItem(item, 0);
  }
}

export function endBreaks(training) {
  for (const item of training.items.filter(isRunningBreak)) {
    item.breakSeconds = Math.round((Date.now() - item.breakStartedAt) / 1000);
    item.breakStartedAt = null;
    saveItem(item, 0);
  }
}

/** Saves the note, and the times of an exercise or the duration of a break. */
export function saveItem(item, delay) {
  const fields = { note: item.note?.trim() || null };
  if (item.kind === 'break') {
    fields.break_seconds = item.breakSeconds;
    fields.break_started_at = toIso(item.breakStartedAt);
  } else {
    fields.started_at = toIso(item.start);
    fields.ended_at = toIso(item.end);
  }
  saveLater(item, async () => {
    must(await db.from('training_items').update(fields).eq('id', item.id));
  }, delay);
}

export function removeItem(training, item) {
  training.items = training.items.filter(i => i !== item);
  cancel(item);
  enqueue(item, async () => {
    must(await db.from('training_items').delete().eq('id', item.id));
  });
}

// Sets. Only sets with reps or seconds are stored.

export function addSet(item) {
  const set = { id: null, position: nextPosition(item.sets), value: null, weight: null, continues: false };
  item.sets.push(set);
  return set;
}

export function saveSet(item, set) {
  saveLater(set, async () => {
    if (set.value === null) {
      if (set.id) must(await db.from('sets').delete().eq('id', set.id));
      set.id = null;
      return;
    }
    const fields = { value: set.value, weight_kg: set.weight, continues: set.continues };
    if (set.id) {
      must(await db.from('sets').update(fields).eq('id', set.id));
    } else {
      const row = { item_id: item.id, position: set.position, ...fields };
      set.id = must(await db.from('sets').insert(row).select('id').single()).id;
    }
  });
}

export function removeSet(item, set) {
  item.sets = item.sets.filter(s => s !== set);
  cancel(set);
  enqueue(set, async () => {
    if (set.id) must(await db.from('sets').delete().eq('id', set.id));
  });
}
