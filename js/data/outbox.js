// Changes other than trainings (new exercises, favourites, plans, goals,
// settings, resolved issues) wait here, on the phone, until the server has
// them. A change shows on screen at once ("apply"), is stored in the outbox,
// and is sent in order by net.js. Every kind can be sent twice without harm,
// because an answer can get lost on the way back.
//
// Things made without a connection get a temporary id below 0 (tempId()).
// Once the server has made the real id, mapId() puts it everywhere: on screen,
// in the changes still waiting and in trainings, which wait for it before they
// are sent (sync.js).
import { setIdResolver, state } from './state.js';
import { allOps, deleteOp, getCache, putCache, putOp } from './local.js';
import { kick, register } from './net.js';
import { saveMirror, saveMirrorSoon } from './mirror.js';
import { classify } from '../supabase.js';
import { log } from './diag.js';
import { toast } from '../ui/toast.js';

const kinds = {}; // kind → { apply(payload, op), send(payload, op), refs(payload) → temp ids, describe(payload), mapped?(payload, from, to) }
let ops = []; // { seq, userId, kind, key, payload, at, tries, failed: { message, at } | null }, oldest first
let nextSeq = 1;
let idMap = {}; // temp id → real id, kept so nothing made offline can lose its link
let sentCount = 0; // changes the server confirmed so far (see sentMark)
let recent = []; // { n, op }: the last ones, for a load that was asked before they were saved
const mapListeners = new Set();

export const tempId = () => -(Math.floor(Math.random() * 2 ** 40) + 1);
export const isTemp = id => typeof id === 'number' && id < 0;
/** The real id for an id that may be temporary (unchanged if not known yet). */
export const realId = id => (isTemp(id) && idMap[id] ? idMap[id] : id);
setIdResolver(realId);

/** Defines what a kind of change does on the phone and on the server. */
export function defineKind(kind, spec) {
  kinds[kind] = spec;
}

/** Calls fn(from, to) when a temporary id gets its real one. */
export function onMapped(fn) {
  mapListeners.add(fn);
}

/** Reads the outbox of this user from the phone (at start). */
export async function restore(userId) {
  const all = await allOps().catch(error => {
    log('idb', `outbox read: ${error.message}`);
    return [];
  });
  nextSeq = Math.max(0, ...all.map(op => op.seq)) + 1;
  ops = all.filter(op => op.userId === userId).sort((a, b) => a.seq - b.seq);
  idMap = (await getCache(`ids:${userId}`).catch(() => null)) ?? {};
  for (const op of ops) op.inFlight = false;
}

/** A mark to pass to applyAll later. */
export const sentMark = () => sentCount;

/**
 * Puts the waiting changes on top of what the server sent (or the copy on the
 * phone). With a mark: also those saved since then, because the server's
 * answer may have been read before they were saved.
 */
export function applyAll(mark = sentCount) {
  const since = recent.filter(r => r.n > mark).map(r => r.op);
  for (const op of [...since, ...ops]) {
    if (op.failed) continue;
    try {
      kinds[op.kind]?.apply(op.payload, op);
    } catch (error) {
      log('outbox', `apply ${op.kind}: ${error.message}`);
    }
  }
}

/**
 * Applies a change on the phone now and sends it soon. A waiting change with
 * the same key is replaced (only the newest counts).
 */
export function enqueue(kind, key, payload) {
  const older = ops.find(op => op.key === key && !op.inFlight);
  if (older) remove(older);
  const op = { seq: nextSeq++, userId: state.user.id, kind, key, payload, at: Date.now(), tries: 0, failed: null };
  ops.push(op);
  kinds[kind].apply(payload, op);
  putOp(stored(op)).catch(error => {
    log('idb', `outbox write: ${error.message}`);
    toast('Could not save on this phone. Keep the app open until it syncs.');
  });
  saveMirrorSoon();
  kick(800);
  return op;
}

const stored = ({ inFlight, ...op }) => op;

function remove(op) {
  ops = ops.filter(o => o !== op);
  deleteOp(op.seq).catch(error => log('idb', `outbox delete: ${error.message}`));
}

/** Waiting changes (not failed), and failed ones, for the Sync card in Settings. */
export const waiting = () => ops.filter(op => !op.failed);
export const failed = () => ops.filter(op => op.failed);
export const describe = op => kinds[op.kind]?.describe?.(op.payload) ?? op.kind;

export function retryFailed(op) {
  op.failed = null;
  op.tries = 0;
  putOp(stored(op)).catch(() => {});
  kick(0);
}

/** Gives up a change that the server refused. What it changed on the phone stays until the next load. */
export function discardFailed(op) {
  remove(op);
  saveMirrorSoon();
}

/** Temporary ids an op still needs (their real ids are not known yet). */
const missing = op => (kinds[op.kind].refs?.(op.payload) ?? []).filter(id => isTemp(id) && !idMap[id]);

/** True if a waiting change would make the thing with this temporary id. */
const willCreate = id => ops.some(op => !op.failed && kinds[op.kind].creates?.(op.payload) === id);

async function flush() {
  for (;;) {
    const op = ops.find(o => !o.failed && !missing(o).length);
    if (!op) break;
    op.inFlight = true;
    try {
      await kinds[op.kind].send(op.payload, op);
      op.inFlight = false;
      await saveMirror(); // the copy on the phone has it before the outbox lets go of it
      remove(op);
      recent = [...recent.filter(r => r.n > sentCount - 50), { n: ++sentCount, op }];
    } catch (raw) {
      op.inFlight = false;
      const error = classify(raw);
      if (error.kind !== 'refused') throw error; // the round ends; this change waits
      op.tries++;
      if (error.status === 403 && op.tries < 3) throw error; // may be a login being renewed
      op.failed = { message: error.message, at: Date.now() };
      log('outbox', `refused ${op.kind}: ${error.message}`);
      putOp(stored(op)).catch(() => {});
      toast(`Not saved: ${describe(op)}. See Settings → Unsaved changes.`);
    }
  }
  // Changes that need something that can no longer be made (it failed): failed too.
  for (const op of ops) {
    if (op.failed || !missing(op).length || missing(op).some(willCreate)) continue;
    op.failed = { message: 'It needs something that could not be saved.', at: Date.now() };
    putOp(stored(op)).catch(() => {});
  }
}

register(flush, () => ops.some(op => !op.failed));

/**
 * The server made the real id for a temporary one. Stored first, so a restart
 * in between cannot lose the link; then put everywhere.
 */
export async function mapId(from, to) {
  idMap[from] = to;
  await putCache(`ids:${state.user.id}`, idMap).catch(error => log('idb', `id map: ${error.message}`));
  for (const op of ops) {
    if (kinds[op.kind].mapped?.(op.payload, from, to)) putOp(stored(op)).catch(() => {});
  }
  for (const fn of mapListeners) fn(from, to);
  saveMirrorSoon();
}

/** Replaces a temporary id in a list of ids or objects; true if anything changed. */
export function swapId(list, from, to, field = null) {
  let changed = false;
  list.forEach((x, i) => {
    if (field === null && x === from) {
      list[i] = to;
      changed = true;
    } else if (field !== null && x?.[field] === from) {
      x[field] = to;
      changed = true;
    }
  });
  return changed;
}

/** Real ids for temporary ones already made (e.g. in a copy read from the phone). */
export const knownIds = () => idMap;
