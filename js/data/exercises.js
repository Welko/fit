// Exercises and favourites, saved through the outbox: they show at once and
// reach the server when it can be reached. An exercise made without a
// connection has a temporary id until the server has made it.
import { call, db } from '../supabase.js';
import { state, exerciseById } from './state.js';
import { EXERCISE_COLUMNS, toExercise } from './rows.js';
import { BUCKET, showLocalImage } from './images.js';
import { defineKind, enqueue, isTemp, mapId, onMapped, realId, swapId, tempId } from './outbox.js';
import { toast } from '../ui/toast.js';

const byName = (a, b) => a.name.localeCompare(b.name);
const nameKey = name => name.trim().toLowerCase();

// New or changed exercise: { id (temporary for a new one), name, categoryId, measure }
defineKind('exercise.save', {
  apply(p) {
    const existing = exerciseById(p.id);
    const fields = { name: p.name, categoryId: p.categoryId, measure: p.measure };
    if (existing) Object.assign(existing, fields);
    else {
      state.exercises.push({ id: p.id, ...fields, imagePath: null, archived: false, mine: true });
      state.exercises.sort(byName);
    }
  },
  creates: p => (isTemp(p.id) ? p.id : null),
  async send(p) {
    const fields = { name: p.name, category_id: p.categoryId, measure: p.measure };
    if (!isTemp(p.id)) {
      await call(db.from('exercises').update(fields).eq('id', p.id).select('id').single());
      return;
    }
    const result = await db.from('exercises').insert(fields).select(EXERCISE_COLUMNS).single();
    if (result.error?.code === '23505') {
      // Already there: sent before and the answer got lost, or added meanwhile by someone else. Use that one.
      const rows = await call(db.from('exercises').select(EXERCISE_COLUMNS));
      const row = rows.find(r => nameKey(r.name) === nameKey(p.name));
      if (!row) throw result.error;
      if (row.category_id !== p.categoryId || row.measure !== p.measure) toast(`“${row.name}” already existed, so that one is used.`);
      await mapId(p.id, row.id);
      Object.assign(exerciseById(row.id), toExercise(row));
      return;
    }
    const row = await call(Promise.resolve(result));
    await mapId(p.id, row.id);
  },
  mapped(p, from, to) {
    if (p.id !== from) return false;
    p.id = to;
    return true;
  },
  describe: p => `exercise “${p.name}”`,
});

// A new photo: { exerciseId, bytes (ArrayBuffer of a JPEG) }. Shown from the phone until uploaded.
defineKind('exercise.image', {
  apply(p, op) {
    const exercise = exerciseById(p.exerciseId);
    if (exercise) exercise.imagePath = showLocalImage(p.uploaded ? p.path : `local:${op.seq}`, p.bytes);
  },
  refs: p => [p.exerciseId],
  async send(p, op) {
    const path = `${p.exerciseId}/${op.at}.jpg`; // the same path when sent again
    const { error } = await db.storage.from(BUCKET).upload(path, new Blob([p.bytes], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
    if (error && !/exist|duplicate/i.test(error.message) && String(error.statusCode) !== '409') throw error;
    await call(db.from('exercises').update({ image_path: path }).eq('id', p.exerciseId).select('id').single());
    Object.assign(p, { path, uploaded: true });
    const exercise = exerciseById(p.exerciseId);
    if (exercise) exercise.imagePath = showLocalImage(path, p.bytes); // no need to download what this phone has
  },
  mapped(p, from, to) {
    if (p.exerciseId !== from) return false;
    p.exerciseId = to;
    return true;
  },
  describe: p => `photo of “${exerciseById(p.exerciseId)?.name ?? 'an exercise'}”`,
});

// Favourite on or off: { exerciseId, on }
defineKind('favourite.set', {
  apply(p) {
    if (p.on) state.favourites.add(p.exerciseId);
    else state.favourites.delete(p.exerciseId);
  },
  refs: p => [p.exerciseId],
  async send(p) {
    if (!p.on) {
      await call(db.from('favourites').delete().eq('exercise_id', p.exerciseId));
      return;
    }
    const result = await db.from('favourites').insert({ exercise_id: p.exerciseId });
    if (result.error?.code !== '23505') await call(Promise.resolve(result)); // already a favourite: fine
  },
  mapped(p, from, to) {
    if (p.exerciseId !== from) return false;
    p.exerciseId = to;
    return true;
  },
  describe: p => `favourite “${exerciseById(p.exerciseId)?.name ?? 'exercise'}”`,
});

// The real id of an exercise made without a connection, on screen.
onMapped((from, to) => {
  const temp = exerciseById(from);
  if (temp) {
    if (exerciseById(to)) state.exercises = state.exercises.filter(e => e !== temp); // it existed already
    else temp.id = to;
  }
  if (state.favourites.delete(from)) state.favourites.add(to);
  for (const plan of state.plans) swapId(plan.items, from, to, 'exerciseId');
});

/**
 * Saves an exercise on the phone now and on the server when it can. Anyone
 * adds; admins, or whoever added it, change it. `photo` is an optional JPEG blob.
 */
export async function saveExercise({ id, name, categoryId, measure, photo }) {
  const exerciseId = id ? realId(id) : tempId();
  enqueue('exercise.save', `exercise:${exerciseId}`, { id: exerciseId, name, categoryId, measure });
  if (photo) enqueue('exercise.image', `image:${exerciseId}`, { exerciseId, bytes: await photo.arrayBuffer() });
  return exerciseById(exerciseId);
}

export function setFavourite(exerciseId, on) {
  enqueue('favourite.set', `fav:${exerciseId}`, { exerciseId, on });
}
