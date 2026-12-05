import { db, must } from '../supabase.js';
import { state } from './state.js';
import { ITEM_COLUMNS, TRAINING_COLUMNS, toItem, toIso, toTraining } from './rows.js';
import { cancel, enqueue, flushSaves, saveLater } from './queue.js';

const UNIQUE_VIOLATION = '23505';

const nextPosition = list => Math.max(0, ...list.map(x => x.position)) + 1;
export const isRunningBreak = item => item.kind === 'break' && item.breakStartedAt !== null;
export const loggedSets = item => item.sets.filter(set => set.value !== null);

/** Set numbers for a list of sets; null for a set that continues the one before. */
export function setNumbers(sets) {
  let n = 0;
  return sets.map((set, i) => (i > 0 && set.continues ? null : ++n));
}

// Trainings

/** Starts a training, or picks up the one already running on another device. */
export async function startTraining() {
  const insert = await db.from('trainings').insert({ started_at: toIso(Date.now()) }).select(TRAINING_COLUMNS).single();
  const row = insert.error?.code === UNIQUE_VIOLATION
    ? must(await db.from('trainings').select(TRAINING_COLUMNS).is('ended_at', null).single())
    : must(insert);
  const training = toTraining(row);
  state.trainings = [training, ...state.trainings.filter(t => t.id !== training.id)];
  return training;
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
    must(await db.from('trainings').update({ note }).eq('id', training.id));
  });
}

export function saveStart(training) {
  saveLater(training, async () => {
    must(await db.from('trainings').update({ started_at: toIso(training.start) }).eq('id', training.id));
  });
}

/** Ends running breaks, drops exercises without sets and stores the end time. */
export async function finishTraining(training, end) {
  endBreaks(training);
  await flushSaves();

  for (const item of training.items) item.sets = item.sets.filter(set => set.id !== null);
  const empty = training.items.filter(item => item.kind === 'exercise' && !item.sets.length);
  if (empty.length) must(await db.from('training_items').delete().in('id', empty.map(item => item.id)));
  training.items = training.items.filter(item => !empty.includes(item));

  const ended = Math.max(end, training.start);
  must(await db.from('trainings').update({ ended_at: toIso(ended) }).eq('id', training.id));
  training.end = ended;
}

export async function resumeTraining(training) {
  must(await db.from('trainings').update({ ended_at: null }).eq('id', training.id));
  training.end = null;
}

/** Hides the training. Only the admin can delete it. */
export async function archiveTraining(training) {
  await flushSaves();
  const ended = training.end ?? Date.now();
  must(await db.from('trainings').update({ archived: true, ended_at: toIso(ended) }).eq('id', training.id));
  state.trainings = state.trainings.filter(t => t !== training);
}

// Items: exercises and breaks

async function insertItem(training, fields) {
  const row = { training_id: training.id, position: nextPosition(training.items), ...fields };
  const item = toItem(must(await db.from('training_items').insert(row).select(ITEM_COLUMNS).single()));
  training.items.push(item);
  return item;
}

export function addExercise(training, exerciseId) {
  endBreaks(training);
  return insertItem(training, { kind: 'exercise', exercise_id: exerciseId });
}

export function startBreak(training) {
  return insertItem(training, { kind: 'break', break_started_at: toIso(Date.now()) });
}

export function endBreaks(training) {
  for (const item of training.items.filter(isRunningBreak)) {
    item.breakSeconds = Math.round((Date.now() - item.breakStartedAt) / 1000);
    item.breakStartedAt = null;
    saveItem(item, 0);
  }
}

/** Saves the note and, for breaks, the duration. */
export function saveItem(item, delay) {
  const fields = { note: item.note?.trim() || null };
  if (item.kind === 'break') {
    fields.break_seconds = item.breakSeconds;
    fields.break_started_at = toIso(item.breakStartedAt);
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
