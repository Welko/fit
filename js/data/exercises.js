import { db, must } from '../supabase.js';
import { state, exerciseById } from './state.js';
import { EXERCISE_COLUMNS, toExercise } from './rows.js';
import { uploadImage } from './images.js';

/** Inserts or updates an exercise (editors only). `photo` is an optional JPEG blob. */
export async function saveExercise({ id, name, categoryId, measure, photo }) {
  const fields = { name, category_id: categoryId, measure };
  const query = id ? db.from('exercises').update(fields).eq('id', id) : db.from('exercises').insert(fields);
  let row = must(await query.select(EXERCISE_COLUMNS).single());

  if (photo) {
    const imagePath = await uploadImage(row.id, photo);
    row = must(await db.from('exercises').update({ image_path: imagePath }).eq('id', row.id).select(EXERCISE_COLUMNS).single());
  }

  const exercise = toExercise(row);
  const existing = exerciseById(exercise.id);
  if (existing) Object.assign(existing, exercise);
  else state.exercises.push(exercise);
  return exercise;
}

export async function setFavourite(exerciseId, on) {
  if (on) must(await db.from('favourites').insert({ exercise_id: exerciseId }));
  else must(await db.from('favourites').delete().eq('exercise_id', exerciseId));

  if (on) state.favourites.add(exerciseId);
  else state.favourites.delete(exerciseId);
}
