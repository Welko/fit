import { db, must } from '../supabase.js';
import { state } from './state.js';
import { EXERCISE_COLUMNS, PLAN_COLUMNS, TRAINING_COLUMNS, toCategory, toExercise, toPlan, toTraining } from './rows.js';
import { signImages } from './images.js';

export async function loadAll() {
  const results = await Promise.all([
    db.from('profiles').select('is_editor, colour_blind').eq('id', state.user.id).single(),
    db.from('categories').select('id, name, color, color_cb').order('sort'),
    db.from('exercises').select(EXERCISE_COLUMNS).order('name'),
    db.from('favourites').select('exercise_id'),
    db.from('trainings').select(TRAINING_COLUMNS).eq('archived', false).order('started_at', { ascending: false }),
    db.from('plans').select(PLAN_COLUMNS).order('name'),
    db.from('weekly_goals').select('category_id, sets'),
  ]);
  const [profile, categories, exercises, favourites, trainings, plans, goals] = results.map(must);

  state.profile = { isEditor: profile.is_editor, colourBlind: profile.colour_blind };
  state.categories = categories.map(toCategory);
  state.exercises = exercises.map(toExercise);
  state.favourites = new Set(favourites.map(f => f.exercise_id));
  state.trainings = trainings.map(toTraining);
  state.plans = plans.map(toPlan);
  state.goals = Object.fromEntries(goals.map(g => [g.category_id, g.sets]));

  // Without signed URLs the thumbnails show initials, so don't fail the load.
  await signImages(state.exercises.map(e => e.imagePath)).catch(console.warn);
}
