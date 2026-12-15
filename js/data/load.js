// Getting the data on screen. The app opens with the copy kept on the phone
// (mirror.js): at once, and the same with or without a connection. Then it
// asks the server for the newest data in the background and puts it in place,
// keeping everything the server does not have yet: trainings with changes on
// their way (sync.js) and the changes waiting in the outbox (outbox.js).
import { call, db } from '../supabase.js';
import { state } from './state.js';
import { EXERCISE_COLUMNS, PLAN_COLUMNS, TRAINING_COLUMNS, toCategory, toExercise, toPlan, toTraining } from './rows.js';
import { signImages } from './images.js';
import { allTrainings, deleteTraining, getCache, putTraining } from './local.js';
import { adopt, busy, sendMark, sentSince, setFetcher, track } from './sync.js';
import { restsToRows } from './trainings.js';
import { diff, snapshot } from './changes.js';
import { ISSUE_COLUMNS, toIssue } from './issues.js';
import { applyAll, knownIds, restore, sentMark } from './outbox.js';
import { readMirror, saveMirror } from './mirror.js';
import { log } from './diag.js';

const optional = result => (result.error ? { data: [] } : result);

async function fetchAll() {
  return Promise.all([
    call(db.from('profiles').select('*').eq('id', state.user.id).single()), // * while 0018 renames is_editor to is_admin
    call(db.from('categories').select('id, name, color').order('sort')),
    call(db.from('exercises').select(EXERCISE_COLUMNS).order('name')),
    call(db.from('favourites').select('exercise_id')),
    call(db.from('trainings').select(TRAINING_COLUMNS).eq('archived', false).order('started_at', { ascending: false })),
    call(db.from('plans').select(PLAN_COLUMNS).order('name')),
    call(db.from('weekly_goals').select('category_id, sets')),
    // the exercises this user added (who added one is private to them)
    call(db.rpc('my_exercise_ids').then(optional)),
    call(db.from('sync_issues').select(ISSUE_COLUMNS).order('created_at', { ascending: false }).then(optional)),
  ]);
}

/** Puts server rows (or the old cached copy of them) in the state. Trainings in `keep` stay as they are. */
function applyRows(rows, keep = new Map()) {
  const [profile, categories, exercises, favourites, trainings, plans, goals, mine = [], issues = []] = rows;
  const mineIds = new Set(mine);
  state.profile = { ...state.profile, isAdmin: Boolean(profile.is_admin ?? profile.is_editor), weightStep: Number(profile.weight_step ?? 1.25) };
  state.issues = issues.map(toIssue);
  state.categories = categories.map(toCategory);
  state.exercises = exercises.map(row => ({ ...toExercise(row), mine: mineIds.has(row.id) }));
  state.favourites = new Set(favourites.map(f => f.exercise_id));
  const loaded = trainings.map(toTraining).filter(t => !keep.has(t.clientId));
  loaded.forEach(track);
  state.trainings = [...loaded, ...[...keep.values()].filter(t => !t.archived)];
  state.plans = plans.map(toPlan);
  state.goals = Object.fromEntries(goals.map(g => [g.category_id, g.sets]));
}

function applyMirror(copy) {
  Object.assign(state, {
    profile: { ...state.profile, ...copy.profile },
    categories: copy.categories,
    exercises: copy.exercises,
    favourites: new Set(copy.favourites),
    plans: copy.plans,
    goals: copy.goals,
    issues: copy.issues,
    trainings: copy.trainings.map(restsToRows),
  });
  state.trainings.forEach(track);
}

/** Temporary ids that got their real ones while this copy was not being updated. */
function useKnownIds() {
  const ids = knownIds();
  const real = id => ids[id] ?? id;
  for (const e of state.exercises) e.id = real(e.id);
  state.favourites = new Set([...state.favourites].map(real));
  for (const p of state.plans) {
    p.id = real(p.id);
    for (const i of p.items) i.exerciseId = real(i.exerciseId);
  }
  for (const t of state.trainings) {
    t.planId = real(t.planId);
    for (const i of t.items) i.exerciseId = real(i.exerciseId);
  }
}

/**
 * Opens with what the phone has (no network). Returns false if it has
 * nothing for this user yet (first login on this phone).
 */
export async function openLocal() {
  await restore(state.user.id);
  const copy = await readMirror(state.user.id);
  if (copy) applyMirror(copy);
  else {
    // The app before this version kept the server's rows instead.
    const cached = await getCache('load').catch(() => null);
    if (cached?.userId !== state.user.id) return false;
    applyRows(cached.rows);
  }
  useKnownIds();
  await mergeLocal(true, new Map());
  applyAll();
  state.loaded = true;
  log('load', `opened from phone: ${state.trainings.length} trainings`);
  signImages(state.exercises.map(e => e.imagePath)).catch(() => {});
  return true;
}

const fingerprint = () => JSON.stringify([state.profile, state.exercises, [...state.favourites], state.plans, state.goals, state.issues, state.trainings]);

/**
 * Loads everything from the server and puts it in place. Trainings with
 * changes on their way stay as they are on the phone (the server's copy read
 * meanwhile can be older), and waiting changes are applied on top. Returns
 * true if anything on screen changed. Throws a RequestError without an answer.
 */
export async function refreshFromServer() {
  const before = state.trainings;
  const was = state.loaded ? fingerprint() : null;
  const mark = sendMark();
  const outboxMark = sentMark();
  const busyBefore = new Set(before.filter(busy));
  const rows = await fetchAll();
  const keep = new Map(before.filter(t => busyBefore.has(t) || busy(t) || sentSince(t, mark)).map(t => [t.clientId, t]));
  applyRows(rows, keep);
  await mergeLocal(false, keep);
  applyAll(outboxMark);
  state.loaded = true;
  await saveMirror(); // (the old copy, 'load', stays: the version before would still use it)
  // Without signed URLs the thumbnails show initials, so don't fail the load.
  await signImages(state.exercises.map(e => e.imagePath)).catch(error => log('load', `images: ${error.message}`));
  const changed = was !== fingerprint();
  log('load', `from server${changed ? '' : ', nothing new'}`);
  return changed;
}

/** Trainings kept on the phone (sync.js) in place of the server's or the copy's. */
async function mergeLocal(offline, keep) {
  const records = await allTrainings().catch(error => {
    log('idb', `trainings read: ${error.message}`);
    return [];
  });
  const ids = knownIds();
  for (const rec of records) {
    const training = restsToRows(rec.training);
    if (rec.userId !== state.user.id || keep.has(training.clientId)) continue; // memory has the newest copy
    training.planId = ids[training.planId] ?? training.planId;
    for (const item of training.items) item.exerciseId = ids[item.exerciseId] ?? item.exerciseId;
    const i = state.trainings.findIndex(t => t.clientId === training.clientId);
    // Changes the server does not have yet: batches waiting, or (app before 0019) an unsent version.
    const dirty = rec.base === undefined ? rec.version > rec.synced : Boolean(rec.queue?.length) || !sameAsBase(training, rec.base);
    if (dirty || offline || i < 0) {
      // The phone's copy is newer (or the server's is out of reach).
      if (i >= 0) state.trainings.splice(i, 1);
      if (!training.archived && (dirty || offline)) state.trainings.push(training);
      if (dirty || offline) adopt(training, rec);
      else deleteTraining(training.clientId).catch(() => {});
    } else if (state.trainings[i].end !== null) {
      deleteTraining(training.clientId).catch(() => {}); // finished and on the server
    } else {
      // Still running: keep the phone's copy up to date with the server's.
      putTraining({ userId: state.user.id, training: structuredClone(state.trainings[i]), base: snapshot(state.trainings[i]), queue: [], gone: [],
        revision: state.trainings[i].revision }).catch(() => {});
    }
  }
  state.trainings.sort((a, b) => b.start - a.start);
}

const sameAsBase = (training, base) => base !== null && diff(base, snapshot(training)) === null;

/** One training as the server has it now, or null. */
async function fetchTraining(clientId) {
  const row = await call(db.from('trainings').select(TRAINING_COLUMNS).eq('client_id', clientId).maybeSingle());
  return row ? toTraining(row) : null;
}
setFetcher(fetchTraining);
