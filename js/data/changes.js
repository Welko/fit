// What changed in a training since the server last confirmed it, as a batch
// for sync_training() (0019). No browser APIs here, so it can be tested alone.
//
// A snapshot is the training as the server stores it, by row id:
//   { training: {fields}, items: {clientId: {fields}}, sets: {clientId: {item, fields}} }
// The batch holds only changed fields ("set") with their values before ("was"),
// new rows (no "was") and removed rows ("deleted", with their last values).

const iso = ms => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
/** Kilograms with at most 2 decimals, as the database keeps them (no float noise like 61.250000001). */
export const roundKg = kg => (kg === null || kg === undefined ? null : Math.round(kg * 100) / 100);

const TRAINING_FIELDS = ['started_at', 'ended_at', 'note', 'plan_id', 'archived', 'counts_previous_week'];
const ITEM_FIELDS = ['position', 'kind', 'exercise_id', 'break_seconds', 'break_started_at', 'started_at', 'ended_at', 'note'];
const SET_FIELDS = ['position', 'value', 'weight_kg', 'continues', 'is_break'];

/**
 * Positions that keep the list's order: a row keeps its stored position while
 * that is after the one before; otherwise (a row added in between, or never
 * stored) it gets the next number. Gaps (e.g. a set logged on the watch) stay,
 * so nothing is renumbered that does not need it.
 */
export function orderPositions(rows) {
  let prev = 0;
  return rows.map(row => {
    prev = Number.isInteger(row.position) && row.position > prev ? row.position : prev + 1;
    return prev;
  });
}

/** The training as the server stores it. Rows without reps or seconds yet are left out. */
export function snapshot(t) {
  const items = {};
  const sets = {};
  const itemPositions = orderPositions(t.items);
  t.items.forEach((item, k) => {
    const isBreak = item.kind === 'break';
    items[item.clientId] = {
      position: itemPositions[k],
      kind: item.kind,
      exercise_id: item.exerciseId ?? null,
      break_seconds: isBreak ? item.breakSeconds ?? null : null,
      break_started_at: isBreak ? iso(item.breakStartedAt) : null,
      started_at: isBreak ? null : iso(item.start),
      ended_at: isBreak ? null : iso(item.end),
      note: item.note?.trim() || null,
    };
    const filled = item.sets.filter(s => s.value !== null);
    const setPositions = orderPositions(filled);
    filled.forEach((s, i) => {
      sets[s.clientId] = {
        item: item.clientId,
        position: setPositions[i],
        value: s.value,
        weight_kg: roundKg(s.weight),
        continues: Boolean(s.continues),
        is_break: Boolean(s.isBreak),
      };
    });
  });
  return {
    training: {
      started_at: iso(t.start),
      ended_at: iso(t.end),
      note: t.note?.trim() || null,
      plan_id: t.planId ?? null,
      archived: Boolean(t.archived),
      counts_previous_week: Boolean(t.prevWeek),
    },
    items,
    sets,
  };
}

/** { set, was } for the fields that differ, or null. Without `before`, every field is new (no "was"). */
function fieldChanges(fields, before, after) {
  if (!before) return { set: Object.fromEntries(fields.map(f => [f, after[f]])) };
  const changed = fields.filter(f => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  if (!changed.length) return null;
  return { set: Object.fromEntries(changed.map(f => [f, after[f]])), was: Object.fromEntries(changed.map(f => [f, before[f]])) };
}

/**
 * The changes from snapshot `base` (null: the server has nothing yet) to `cur`,
 * or null if there are none. Removed sets come before removed items.
 */
export function diff(base, cur) {
  const items = [];
  const sets = [];
  const deleted = [];
  const training = fieldChanges(TRAINING_FIELDS, base?.training, cur.training);

  for (const [id, row] of Object.entries(cur.items)) {
    const ch = fieldChanges(ITEM_FIELDS, base?.items[id], row);
    if (ch) items.push({ client_id: id, ...ch });
  }
  for (const [id, row] of Object.entries(cur.sets)) {
    const before = base?.sets[id];
    const ch = fieldChanges(SET_FIELDS, before && before.item === row.item ? before : null, row);
    if (ch) sets.push({ client_id: id, item: row.item, ...ch });
  }
  for (const [id, row] of Object.entries(base?.sets ?? {})) {
    if (!cur.sets[id]) deleted.push({ client_id: id, was: pick(SET_FIELDS, row) });
  }
  for (const [id, row] of Object.entries(base?.items ?? {})) {
    if (!cur.items[id]) deleted.push({ client_id: id, was: pick(ITEM_FIELDS, row) });
  }
  if (!training && !items.length && !sets.length && !deleted.length) return null;
  return { training: training ?? {}, items, sets, deleted };
}

const pick = (fields, row) => Object.fromEntries(fields.map(f => [f, row[f]]));

/** A batch for sync_training(), from a diff. */
export function toBatch(changes, clientId, batchId, at, source = 'phone') {
  return {
    v: 1,
    batch_id: batchId,
    source,
    training: { client_id: clientId, at: new Date(at).toISOString(), ...changes.training },
    items: changes.items,
    sets: changes.sets,
    deleted: changes.deleted,
  };
}
