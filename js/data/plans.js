import { fmtSeconds } from '../format.js';
import { call, db } from '../supabase.js';
import { firstChars } from '../text.js';
import { state, exerciseById, planById } from './state.js';
import { newId, changed } from './sync.js';
import { defineKind, enqueue, isTemp, mapId, onMapped, realId, tempId } from './outbox.js';

// Plans are saved through the outbox: on the phone at once, on the server when
// it can be reached, whole (save_plan(), 0020), so another device never sees
// half a plan. Each plan has a client id made where it was made, so sending
// it twice cannot make two plans.

const byName = (a, b) => a.name.localeCompare(b.name);

// { clientId, id (temporary for a new plan), name, abbr, color, note, items: [{ exerciseId, sets, setsMax, min, max, weight, note }] }
defineKind('plan.save', {
  apply(p) {
    const plan = { id: p.id, clientId: p.clientId, name: p.name, abbr: p.abbr, color: p.color, note: p.note, items: p.items.map(i => ({ ...i })) };
    state.plans = [...state.plans.filter(x => (!p.clientId || x.clientId !== p.clientId) && x.id !== p.id), plan].sort(byName);
  },
  refs: p => p.items.map(i => i.exerciseId),
  creates: p => (isTemp(p.id) ? p.id : null),
  async send(p) {
    if (!p.clientId) {
      // A plan from the copy kept by the app before 0020 (no client id yet): ask for it.
      p.clientId = (await call(db.from('plans').select('client_id').eq('id', p.id).single())).client_id;
      const plan = planById(p.id);
      if (plan) plan.clientId = p.clientId;
    }
    const id = await call(db.rpc('save_plan', { doc: planDoc(p) }));
    if (isTemp(p.id)) await mapId(p.id, id);
  },
  mapped(p, from, to) {
    let used = false;
    if (p.id === from) {
      p.id = to;
      used = true;
    }
    for (const i of p.items) {
      if (i.exerciseId === from) {
        i.exerciseId = to;
        used = true;
      }
    }
    return used;
  },
  describe: p => `plan “${p.name}”`,
});

const planDoc = p => ({
  client_id: p.clientId,
  name: p.name,
  abbr: p.abbr,
  color: p.color,
  note: p.note?.trim() || null,
  items: p.items.map(item => ({
    exercise_id: item.exerciseId,
    sets: item.sets,
    sets_max: item.setsMax != null && item.setsMax !== item.sets ? item.setsMax : null,
    value_min: item.min,
    value_max: item.max,
    weight_kg: item.weight,
    note: item.note?.trim() || null,
  })),
});

// { clientId, id, name }
defineKind('plan.delete', {
  apply(p) {
    state.plans = state.plans.filter(x => (!p.clientId || x.clientId !== p.clientId) && x.id !== p.id);
    // Trainings that followed it follow none (the server does the same).
    for (const training of state.trainings) {
      if (training.planId !== p.id) continue;
      training.planId = null;
      changed(training);
    }
  },
  async send(p) {
    if (p.clientId) await call(db.from('plans').delete().eq('client_id', p.clientId));
    else await call(db.from('plans').delete().eq('id', p.id)); // (a plan from before 0020's copy)
  },
  describe: p => `deleting plan “${p.name}”`,
});

// The real id of a plan made without a connection, on screen.
onMapped((from, to) => {
  const plan = planById(from);
  if (plan) plan.id = to;
});

/**
 * What the database would refuse in a plan (its checks, 0005/0006/0011), in
 * words, or null. Checked before saving: a refusal would only show later.
 */
export function planProblem({ name, abbr, note, items }) {
  if (!name?.trim()) return 'Give the plan a name.';
  if (name.trim().length > 60) return 'The name can be at most 60 characters.';
  if (!abbr?.trim()) return 'Give the plan an icon text.';
  if ((note ?? '').length > 1000) return 'The notes can be at most 1000 characters.';
  for (const i of items) {
    const what = exerciseById(i.exerciseId)?.name ?? 'An exercise';
    const bad = n => n != null && !(Number.isInteger(n) && n >= 1 && n <= 20);
    if (bad(i.sets) || bad(i.setsMax)) return `${what}: sets must be from 1 to 20.`;
    if (i.sets != null && i.setsMax != null && i.setsMax < i.sets) return `${what}: sets “to” is smaller than sets.`;
    if (i.min != null && i.max != null && i.max < i.min) return `${what}: “to” is smaller than “from”.`;
    if (i.weight != null && !(i.weight >= 0 && i.weight < 10000)) return `${what}: the weight must be below 10,000 kg.`;
    if ((i.note ?? '').length > 200) return `${what}: the note can be at most 200 characters.`;
  }
  return null;
}

/** Saves a plan on the phone now and on the server when it can. Returns the plan as shown. */
export function savePlan({ id, clientId, name, abbr, color, note, items }) {
  const existing = id ? planById(id) : null;
  const p = {
    // A new plan gets its client id here; an old one keeps its own (unknown only in the copy from before 0020).
    clientId: clientId ?? (existing ? existing.clientId ?? null : newId()),
    id: existing?.id ?? (id ? realId(id) : tempId()),
    name,
    abbr,
    color,
    note: note?.trim() || null,
    items: items.map(i => ({
      exerciseId: i.exerciseId, sets: i.sets, setsMax: i.setsMax != null && i.setsMax !== i.sets ? i.setsMax : null,
      min: i.min, max: i.max, weight: i.weight, note: i.note?.trim() || null,
    })),
  };
  enqueue('plan.save', `plan:${p.clientId ?? p.id}`, p);
  return planById(p.id);
}

export function deletePlan(plan) {
  enqueue('plan.delete', `plan:${plan.clientId ?? plan.id}`, { clientId: plan.clientId ?? null, id: plan.id, name: plan.name });
}

// Export / import. Exercises are referred to by name, so a file stays readable.

export function planToJson(plan) {
  return {
    reps_plan: 1,
    name: plan.name,
    abbr: plan.abbr,
    color: plan.color,
    note: plan.note,
    items: plan.items.map(item => ({
      exercise: exerciseById(item.exerciseId).name,
      sets: item.sets, sets_max: item.setsMax ?? null, min: item.min, max: item.max, weight_kg: item.weight, note: item.note,
    })),
  };
}

/** A code as shown and typed: K7QM-2XPA. */
export const fmtCode = code => `${code.slice(0, 4)}-${code.slice(4)}`;

/** A code (good for 7 days) others can copy this plan with (0023); the copy has no notes. Needs a connection. */
export async function sharePlanCode(plan) {
  const json = planToJson(plan);
  return call(db.rpc('share_plan', { p_plan: { ...json, note: null, items: json.items.map(i => ({ ...i, note: null })) } }));
}

/** The plan behind a code, as a draft to save. Throws an error to show (also for no connection). */
export async function planFromCode(code) {
  const json = await call(db.rpc('import_plan_share', { p_code: code }));
  if (!json) throw new Error('No plan with this code. Codes last 7 days.');
  return planFromJson(json);
}

const intOrNull = value => (Number.isInteger(value) && value >= 0 ? value : null);

/** A plan draft (not saved) from an exported file. Throws on unknown exercises. */
export function planFromJson(json) {
  if (json?.reps_plan !== 1 || typeof json.name !== 'string' || !Array.isArray(json.items)) {
    throw new Error('This is not a Reps plan file.');
  }
  const byLowerName = new Map(state.exercises.map(e => [e.name.toLowerCase(), e]));
  const missing = json.items.map(i => i.exercise).filter(name => !byLowerName.has(String(name).toLowerCase()));
  if (missing.length) throw new Error(`Unknown exercises: ${missing.join(', ')}`);
  return {
    id: null,
    name: json.name.slice(0, 60),
    abbr: firstChars(String(json.abbr ?? ''), 2) || firstChars(json.name, 2).toUpperCase(),
    color: /^#[0-9a-f]{6}$/i.test(json.color) ? json.color : '#686a6e',
    note: typeof json.note === 'string' ? json.note.slice(0, 1000) : null,
    items: json.items.map(i => ({
      exerciseId: byLowerName.get(String(i.exercise).toLowerCase()).id,
      sets: intOrNull(i.sets),
      setsMax: intOrNull(i.sets_max),
      min: intOrNull(i.min),
      max: intOrNull(i.max),
      weight: typeof i.weight_kg === 'number' && i.weight_kg >= 0 ? i.weight_kg : null,
      note: typeof i.note === 'string' ? i.note.slice(0, 200) : null,
    })),
  };
}

/** "3–4", "3" or "": a range of two numbers that may be missing. */
/** Sets per muscle group: { categoryId: [fewest, most] } (most differs when the plan gives a range of sets). */
export function setsPerGroup(plan) {
  const sets = {};
  for (const item of plan.items) {
    const cat = exerciseById(item.exerciseId)?.categoryId;
    if (cat == null) continue;
    const [lo, hi] = sets[cat] ?? [0, 0];
    const fewest = item.sets || 1; // an exercise without a number of sets counts as one
    sets[cat] = [lo + fewest, hi + Math.max(fewest, item.setsMax ?? fewest)];
  }
  return sets;
}

export const fmtRange = (a, b) => (a !== null && b !== null && a !== b ? `${a}–${b}` : String(a ?? b ?? ''));

/** "4 × 6–8 · 20 kg", "3–4 sets", "0:30–0:45", "1:30". Empty when there is no target. */
export function fmtTarget(item) {
  const time = exerciseById(item.exerciseId)?.measure === 'time';
  const show = n => (time ? fmtSeconds(n) : n);
  const value = item.min !== null && item.max !== null && item.max !== item.min ? `${show(item.min)}–${show(item.max)}`
    : item.min ?? item.max ?? '';
  const one = typeof value === 'number' ? show(value) : value;
  const parts = [];
  const sets = fmtRange(item.sets, item.setsMax ?? null);
  if (sets && one !== '') parts.push(`${sets} × ${one}`);
  else if (sets) parts.push(`${sets} sets`);
  else if (one !== '') parts.push(time ? one : `${one} reps`);
  if (item.weight !== null) parts.push(`${item.weight} kg`);
  return parts.join(' · ');
}

/** Plan items not yet in the training, in plan order (repeats count separately). */
export function remainingItems(plan, training) {
  const done = new Map();
  for (const item of training.items) if (item.kind === 'exercise') done.set(item.exerciseId, (done.get(item.exerciseId) ?? 0) + 1);
  return plan.items.filter(item => {
    const left = done.get(item.exerciseId) ?? 0;
    if (left > 0) done.set(item.exerciseId, left - 1);
    return left === 0;
  });
}
