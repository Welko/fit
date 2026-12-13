// Keeps trainings safe without a connection. Every change is written to the
// phone first (local.js), then the whole training is sent to the server with
// save_training(). Failed sends are retried: every 15 s, when the connection
// returns and when the app comes back to the foreground. A training's copy on
// the phone is removed once the server has its final version.
import { db, must } from '../supabase.js';
import { state } from './state.js';
import { deleteTraining, putTraining } from './local.js';
import { toIso } from './rows.js';
import { toast } from '../ui/toast.js';

const meta = new WeakMap(); // training → { version, synced, timer, running, error }
const pending = new Set(); // trainings with changes the server does not have yet
const RETRY_MS = 15_000;
let sends = 0; // sends started so far; see sentSince

function metaOf(training) {
  if (!meta.has(training)) meta.set(training, { version: 0, synced: 0, timer: null, running: false, error: null });
  return meta.get(training);
}

/** A random id made on the phone, so a training can be created offline. */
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
  return { userId: state.user?.id, training: structuredClone(training), version: m.version, synced: m.synced };
};

/** Registers a training restored from the phone with changes still to send. */
export function adopt(training, version, synced) {
  Object.assign(metaOf(training), { version, synced });
  if (version > synced) {
    pending.add(training);
    schedule(training, 0);
  }
}

/** Call after every change to a training: saves it on the phone now and on the server soon. */
export function changed(training) {
  const m = metaOf(training);
  m.version++;
  pending.add(training);
  putTraining(record(training)).catch(error => {
    console.error(error);
    toast('Could not save on this phone. Keep the app open until it syncs.');
  });
  schedule(training, 800);
  showStatus();
}

function schedule(training, delay) {
  const m = metaOf(training);
  clearTimeout(m.timer);
  m.timer = setTimeout(() => send(training), delay);
}

/** The training as save_training() expects it. Empty rows (no reps yet) are left out. */
function toDoc(t) {
  return {
    client_id: t.clientId,
    started_at: toIso(t.start),
    ended_at: toIso(t.end),
    note: t.note?.trim() || null,
    plan_id: t.planId,
    archived: Boolean(t.archived),
    items: t.items.map(i => ({
      kind: i.kind,
      exercise_id: i.exerciseId,
      break_seconds: i.kind === 'break' ? i.breakSeconds : null,
      break_started_at: i.kind === 'break' ? toIso(i.breakStartedAt) : null,
      started_at: i.kind === 'exercise' ? toIso(i.start) : null,
      ended_at: i.kind === 'exercise' ? toIso(i.end) : null,
      note: i.note?.trim() || null,
      sets: i.sets.filter(s => s.value !== null).map(s => ({ value: s.value, weight_kg: s.weight, continues: s.continues, is_break: Boolean(s.isBreak) })),
    })),
  };
}

const isNetworkError = error => /fetch|network|load failed|offline/i.test(String(error?.message ?? error));

async function send(training) {
  const m = metaOf(training);
  clearTimeout(m.timer);
  if (m.running || m.version === m.synced) return;
  m.running = true;
  m.sent = ++sends;
  const version = m.version;
  try {
    training.id = must(await db.rpc('save_training', { doc: toDoc(training) }));
    m.synced = version;
    m.error = null;
    if (m.version === version) pending.delete(training);
    const current = state.trainings.includes(training);
    // Done with the phone copy once the server has the final state of a finished training.
    if (m.version === version && (training.end !== null || training.archived)) await deleteTraining(training.clientId);
    else if (current || training.archived) await putTraining(record(training));
  } catch (error) {
    if (!isNetworkError(error) && m.error?.message !== error.message) {
      console.error(error);
      toast(`Saved on this phone, but the server refused it: ${error.message}`);
    }
    m.error = error;
  } finally {
    m.running = false;
    showStatus();
    if (m.version > m.synced && !m.error) schedule(training, 0);
  }
}

/** Sends everything not yet on the server. */
export function syncAll() {
  for (const training of pending) {
    metaOf(training).error = null; // try again even after a refusal
    send(training);
  }
}

export const unsynced = training => metaOf(training).version > metaOf(training).synced;

/** True while the phone has changes the server may not have: unsent, or being sent right now. */
export const busy = training => unsynced(training) || metaOf(training).running;

/** A mark to pass to sentSince later. */
export const sendMark = () => sends;

/** True if a send of this training started after `mark`. */
export const sentSince = (training, mark) => (metaOf(training).sent ?? 0) > mark;

/** "Synced" / "Saved on phone", for the training screen. */
export function syncLabel(training) {
  const m = metaOf(training);
  if (m.version === m.synced) return { text: 'Synced', cls: 'ok' };
  return { text: m.error && !isNetworkError(m.error) ? 'Saved on phone · sync failed' : 'Saved on phone · syncing', cls: 'wait' };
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

addEventListener('online', syncAll);
setInterval(syncAll, RETRY_MS);
