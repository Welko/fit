// Keeps trainings safe without a connection, and in step with other devices
// (a watch) logging into the same training. Every change is written to the
// phone first (local.js). Then only what changed since the server last
// confirmed the training is sent, as a batch with its own id, to
// sync_training() (0019). A batch stays on the phone until the server has
// answered, and is sent again unchanged until then, so a lost answer never
// saves anything twice. Sending happens in net.js's rounds (one request at a
// time, retried with growing pauses). What the server could not save as it
// was is kept there as an issue (see issues.js), never dropped.
//
// A training that uses an exercise or plan made without a connection waits
// until the outbox has made it on the server (its id is still temporary).
import { call, classify, db } from '../supabase.js';
import { state } from './state.js';
import { deleteTraining, putTraining } from './local.js';
import { diff, roundKg, snapshot, toBatch } from './changes.js';
import { kick, register } from './net.js';
import { isTemp, onMapped } from './outbox.js';
import { saveMirror, saveMirrorSoon } from './mirror.js';
import { log } from './diag.js';
import { toast } from '../ui/toast.js';

// training → { base, queue, gone, version, running, error, revision, sent, legacy }
//   base:     snapshot the server has (with the queued batches), null for a new training
//   queue:    batches built but not yet answered, oldest first
//   gone:     ids of rows removed in a batch; such an id is never sent again
//   version:  counts changes, to know whether a reload from the server may replace the training
const meta = new WeakMap();
let source = 'phone'; // written into every batch: which device saved it
/** The watch page sends its batches as 'apple-watch'. */
export const setSource = name => { source = name; };
const pending = new Set(); // trainings with changes or batches the server does not have yet
let sends = 0; // sends started so far; see sentSince
const listeners = new Set();

function metaOf(training) {
  if (!meta.has(training)) {
    meta.set(training, { base: undefined, queue: [], gone: [], version: 0, running: false, error: null, revision: training.revision ?? 0 });
  }
  return meta.get(training);
}

/** A random id made on the phone, so trainings and their rows can be created offline. */
export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const record = training => {
  const m = metaOf(training);
  return { userId: state.user?.id, training: structuredClone(training), base: m.base, queue: m.queue, gone: m.gone, revision: m.revision };
};

const save = training => putTraining(record(training)).catch(error => {
  log('idb', `training write: ${error.message}`);
  toast('Could not save on this phone. Keep the app open until it syncs.');
});

/** A training as loaded from the server: what the phone has is what the server has. */
export function track(training) {
  const m = metaOf(training);
  m.base = snapshot(training);
  m.revision = training.revision ?? 0;
}

/**
 * A training restored from the phone. `rec` is what save() stored; records of
 * the app before 0019 ({ version, synced }, rows without ids) are sent whole
 * with save_training() once, then reloaded.
 */
export function adopt(training, rec) {
  const m = metaOf(training);
  if (rec.base === undefined) {
    m.legacy = rec.version > rec.synced; // base stays unknown: a later change also goes the old way
  } else {
    Object.assign(m, { base: rec.base, queue: rec.queue ?? [], gone: rec.gone ?? [], revision: rec.revision ?? 0 });
  }
  if (m.legacy || m.queue.length || diff(m.base, snapshot(withIds(training, m))) !== null) {
    pending.add(training);
    kick(0);
  }
}

/** True if the phone has changes or batches for this training that the server may not have. */
export function dirty(training) {
  const m = metaOf(training);
  if (m.legacy || m.queue.length || m.running) return true;
  return m.base === undefined ? false : diff(m.base, snapshot(withIds(training, m))) !== null;
}

/** Call after every change to a training: saves it on the phone now and on the server soon. */
export function changed(training) {
  const m = metaOf(training);
  if (m.base === undefined) {
    // Not on the server yet: everything is new. On the server but what it has is unknown
    // (a copy from the app before 0019): saved whole the old way, then reloaded.
    if (training.id === null) m.base = null;
    else m.legacy = true;
  }
  m.version++;
  withIds(training, m);
  pending.add(training);
  save(training);
  saveMirrorSoon();
  kick(800);
  showStatus();
}

/**
 * Gives every row an id. A row whose id was removed on the server, or a set
 * that moved to another exercise, gets a new one (the old one is never reused).
 */
function withIds(training, m) {
  const gone = new Set(m.gone);
  for (const item of training.items) {
    if (!item.clientId || gone.has(item.clientId)) item.clientId = newId();
    for (const set of item.sets) {
      const before = m.base?.sets[set.clientId];
      if (!set.clientId || gone.has(set.clientId) || (before && before.item !== item.clientId)) set.clientId = newId();
    }
  }
  return training;
}

/** Uses an exercise or plan the server has not made yet: it cannot be sent before. */
const waitsForIds = training => isTemp(training.planId) || training.items.some(item => isTemp(item.exerciseId));

/** Turns the changes since the last batch into a new batch on the queue (and on the phone). */
function queueChanges(training, m) {
  const cur = snapshot(withIds(training, m));
  const changes = diff(m.base, cur);
  if (!changes) return;
  m.queue.push(toBatch(changes, training.clientId, newId(), Date.now(), source));
  m.gone = [...new Set([...m.gone, ...changes.deleted.map(d => d.client_id)])];
  m.base = cur;
}

/** Sends what the server does not have of one training. Throws (ending the round) when there is no answer. */
async function send(training) {
  const m = metaOf(training);
  if (m.running || waitsForIds(training)) return;
  m.running = true;
  m.sent = ++sends;
  try {
    if (m.legacy) await sendLegacy(training, m);
    if (m.base !== undefined) queueChanges(training, m);
    await save(training);
    while (m.queue.length) {
      const answer = await call(db.rpc('sync_training', { doc: m.queue[0] }));
      m.queue.shift();
      if (answer.status === 'saved') {
        training.id = answer.id ?? training.id;
        m.revision = Math.max(m.revision, answer.revision ?? 0);
      }
      if (answer.status === 'parked' || answer.issues > 0) {
        m.pull = true; // the server kept something as an issue: show what it really has
        notify('issues');
      }
      await save(training);
    }
    m.error = null;
  } catch (raw) {
    const error = classify(raw);
    m.error = error;
    if (error.kind !== 'refused') throw error;
    if (m.error?.message !== m.shown) {
      m.shown = error.message;
      log('sync', `refused: ${error.message}`);
      toast('A change to this training couldn’t be saved. It stays on this phone.');
    }
  } finally {
    m.running = false;
    showStatus();
  }
  if (!m.error && !m.legacy && !diff(m.base, snapshot(withIds(training, m)))) finished(training, m);
}

/** One round's work: every training with something to send, one after the other. */
async function flushTrainings() {
  for (const training of [...pending]) {
    if (!state.trainings.includes(training) && !training.archived) {
      pending.delete(training); // replaced by a newer copy (a reload)
      continue;
    }
    await send(training);
  }
}
register(flushTrainings, () => [...pending].some(t => !waitsForIds(t)));

/** Everything is on the server: forget the phone's copy of a finished training. */
function finished(training, m) {
  pending.delete(training);
  // The copy of the app's data (mirror.js) gets it first: if the app closes in
  // between, it still opens with this training, also without a connection.
  if (training.end !== null || training.archived) saveMirror().then(() => deleteTraining(training.clientId)).catch(() => {});
  if (m.pull) {
    m.pull = false;
    pull(training);
  }
}

/** A change saved on the phone by the app before 0019: sent whole, the old way, then reloaded. */
async function sendLegacy(training, m) {
  let version;
  do {
    version = m.version;
    training.id = await call(db.rpc('save_training', { doc: legacyDoc(training) }));
  } while (m.version !== version); // changed meanwhile: save the newer version too
  const fresh = await fetchTraining(training.clientId);
  if (!fresh || m.version !== version) return; // try again in the next round
  m.legacy = false;
  replace(training, fresh, m);
}
const legacyDoc = t => ({
  client_id: t.clientId, started_at: iso(t.start), ended_at: iso(t.end), note: t.note?.trim() || null, plan_id: t.planId,
  archived: Boolean(t.archived),
  items: t.items.map(i => ({
    kind: i.kind, exercise_id: i.exerciseId,
    break_seconds: i.kind === 'break' ? i.breakSeconds : null, break_started_at: i.kind === 'break' ? iso(i.breakStartedAt) : null,
    started_at: i.kind === 'exercise' ? iso(i.start) : null, ended_at: i.kind === 'exercise' ? iso(i.end) : null,
    note: i.note?.trim() || null,
    sets: i.sets.filter(s => s.value !== null).map(s => ({ value: s.value, weight_kg: roundKg(s.weight), continues: s.continues, is_break: Boolean(s.isBreak) })),
  })),
});
const iso = ms => (ms === null ? null : new Date(ms).toISOString());

// Changes made elsewhere (the watch): the server's revision went up.

let fetchTraining = async () => null; // set by load.js (it knows the columns)
export function setFetcher(fn) {
  fetchTraining = fn;
}

/** Puts the server's copy in place of the phone's, keeping the same object (screens hold it). */
function replace(training, fresh, m) {
  for (const key of Object.keys(training)) if (!(key in fresh)) delete training[key];
  Object.assign(training, fresh);
  m.base = snapshot(training);
  m.revision = fresh.revision ?? m.revision;
  m.queue = [];
}

/** Reloads a training whose revision on the server is newer, once the phone has nothing left to send. */
export async function pull(training) {
  const m = metaOf(training);
  if (dirty(training)) {
    m.pull = true; // after the phone's own changes are on the server
    return;
  }
  const version = m.version;
  const fresh = await fetchTraining(training.clientId).catch(() => null);
  if (!fresh || m.version !== version || dirty(training)) {
    if (fresh) m.pull = true;
    return;
  }
  const wasRunning = training.end === null;
  replace(training, fresh, m);
  if (training.archived) {
    // Discarded on another device: off the screen here too.
    state.trainings = state.trainings.filter(t => t !== training);
    pending.delete(training);
    deleteTraining(training.clientId).catch(console.warn);
    notify('discarded', training);
    return;
  }
  if (training.end === null) save(training);
  notify(wasRunning && training.end !== null ? 'finished' : 'training', training);
}

/**
 * The server says a training is now at `revision`. `row` (from Realtime) tells
 * whether it is running or archived, for one this phone does not show yet.
 */
export function revised(clientId, revision, row = {}) {
  const training = state.trainings.find(t => t.clientId === clientId);
  if (!training) {
    if (row.archived) return; // e.g. the one this phone just discarded
    notify(row.ended_at === null ? 'new' : 'loaded', clientId); // started elsewhere, or logged by an AI app
    return;
  }
  if (revision > metaOf(training).revision) pull(training);
}

/**
 * Calls fn(kind, detail) when something changed elsewhere: 'training' (reloaded),
 * 'finished' or 'discarded' (on another device), 'new' (a training started
 * elsewhere), 'loaded' (another one to show) or 'issues'.
 */
export function onRemote(fn) {
  listeners.add(fn);
}
function notify(kind, detail) {
  for (const fn of listeners) fn(kind, detail);
}

// An exercise or plan made without a connection got its real id: trainings that use it can go.
onMapped((from, to) => {
  for (const training of state.trainings) {
    let used = false;
    if (training.planId === from) {
      training.planId = to;
      used = true;
    }
    for (const item of training.items) {
      if (item.exerciseId === from) {
        item.exerciseId = to;
        used = true;
      }
    }
    if (used) changed(training);
  }
});

/** How many trainings have changes the server does not have yet. */
export const pendingTrainings = () => [...pending].filter(t => dirty(t) || waitsForIds(t)).length;

/** True while the phone has changes the server may not have: unsent, or being sent right now. */
export const busy = training => dirty(training);

/** A mark to pass to sentSince later. */
export const sendMark = () => sends;

/** True if a send of this training started after `mark`. */
export const sentSince = (training, mark) => (metaOf(training).sent ?? 0) > mark;

/** "Saved" / "Not saved yet", for the training screen. */
export function syncLabel(training) {
  const m = metaOf(training);
  if (!dirty(training) && !waitsForIds(training)) return { text: 'Saved', cls: 'ok' };
  if (m.error?.kind === 'refused') return { text: 'Couldn’t save', cls: 'wait' };
  if (m.error?.kind === 'network' || waitsForIds(training)) return { text: 'Not saved yet', cls: 'wait' };
  return { text: 'Saving…', cls: 'wait' };
}

/** Updates the sync labels on screen without re-rendering (keeps the keyboard open). */
function showStatus() {
  for (const el of document.querySelectorAll('[data-sync]')) {
    const training = state.trainings.find(t => t.clientId === el.dataset.sync);
    if (!training) continue;
    const { text, cls } = syncLabel(training);
    el.textContent = text;
    el.className = `sync ${cls}`;
  }
}

