import { db, must } from '../supabase.js';
import { state } from './state.js';
import { EXERCISE_COLUMNS, PLAN_COLUMNS, TRAINING_COLUMNS, toCategory, toExercise, toPlan, toTraining } from './rows.js';
import { signImages } from './images.js';
import { allTrainings, deleteTraining, getCache, putCache, putTraining } from './local.js';
import { adopt, busy, sendMark, sentSince } from './sync.js';
import { restsToRows } from './trainings.js';

async function fetchAll() {
  const results = await Promise.all([
    db.from('profiles').select('*').eq('id', state.user.id).single(), // * while 0018 renames is_editor to is_admin
    db.from('categories').select('id, name, color').order('sort'),
    db.from('exercises').select(EXERCISE_COLUMNS).order('name'),
    db.from('favourites').select('exercise_id'),
    db.from('trainings').select(TRAINING_COLUMNS).eq('archived', false).order('started_at', { ascending: false }),
    db.from('plans').select(PLAN_COLUMNS).order('name'),
    db.from('weekly_goals').select('category_id, sets'),
    // the exercises this user added (who added one is private to them)
    db.rpc('my_exercise_ids').then(result => (result.error ? { data: [] } : result)),
  ]);
  return results.map(must);
}

/**
 * Loads everything from the server, or, without a connection, from the copy
 * kept on the phone. Trainings saved on the phone but not yet on the server
 * replace the server's (older) version.
 */
export async function loadAll() {
  // Trainings with changes on their way to the server are kept as they are in
  // memory: the server's copy read meanwhile can be older (e.g. coming back
  // after locking the phone, when the retried save and this load run together).
  const before = state.trainings;
  const mark = sendMark();
  const busyBefore = new Set(before.filter(busy));
  let rows;
  let offline = false;
  try {
    rows = await fetchAll();
    putCache('load', { userId: state.user.id, rows }).catch(console.warn);
  } catch (error) {
    const cached = await getCache('load').catch(() => null);
    if (cached?.userId !== state.user.id) throw error;
    rows = cached.rows;
    offline = true;
  }
  const [profile, categories, exercises, favourites, trainings, plans, goals, mine = []] = rows;
  const mineIds = new Set(mine);

  state.profile = { isAdmin: Boolean(profile.is_admin ?? profile.is_editor) };
  state.categories = categories.map(toCategory);
  state.exercises = exercises.map(row => ({ ...toExercise(row), mine: mineIds.has(row.id) }));
  state.favourites = new Set(favourites.map(f => f.exercise_id));
  const keep = new Map(before.filter(t => busyBefore.has(t) || busy(t) || sentSince(t, mark)).map(t => [t.clientId, t]));
  state.trainings = [
    ...trainings.map(toTraining).filter(t => !keep.has(t.clientId)),
    ...[...keep.values()].filter(t => !t.archived),
  ];
  state.plans = plans.map(toPlan);
  state.goals = Object.fromEntries(goals.map(g => [g.category_id, g.sets]));
  await mergeLocal(offline, keep);

  // Without signed URLs the thumbnails show initials, so don't fail the load.
  await signImages(state.exercises.map(e => e.imagePath)).catch(console.warn);
}

async function mergeLocal(offline, keep) {
  const records = await allTrainings().catch(error => {
    console.error(error);
    return [];
  });
  for (const { userId, training: stored, version, synced } of records) {
    const training = restsToRows(stored);
    if (userId !== state.user.id || keep.has(training.clientId)) continue; // memory has the newest copy
    const i = state.trainings.findIndex(t => t.clientId === training.clientId);
    const dirty = version > synced;
    if (dirty || offline || i < 0) {
      // The phone's copy is newer (or the server's is out of reach).
      if (i >= 0) state.trainings.splice(i, 1);
      if (!training.archived && (dirty || offline)) state.trainings.push(training);
      if (dirty) adopt(training, version, synced);
      else if (!offline) deleteTraining(training.clientId).catch(console.warn);
    } else if (state.trainings[i].end !== null) {
      deleteTraining(training.clientId).catch(console.warn); // finished and on the server
    } else {
      // Still running: keep the phone's copy up to date with the server's.
      putTraining({ userId: state.user.id, training: structuredClone(state.trainings[i]), version: 0, synced: 0 }).catch(console.warn);
    }
  }
  state.trainings.sort((a, b) => b.start - a.start);
}
