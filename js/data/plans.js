import { db, must } from '../supabase.js';
import { firstChars } from '../text.js';
import { state, exerciseById } from './state.js';
import { PLAN_COLUMNS, toPlan } from './rows.js';
import { whenStored } from './trainings.js';

const byName = (a, b) => a.name.localeCompare(b.name);

/** Inserts or updates a plan and replaces its items. Returns the saved plan. */
export async function savePlan({ id, name, abbr, color, note, items }) {
  const fields = { name, abbr, color, note: note?.trim() || null };
  const planId = id
    ? must(await db.from('plans').update(fields).eq('id', id).select('id').single()).id
    : must(await db.from('plans').insert(fields).select('id').single()).id;

  if (id) must(await db.from('plan_items').delete().eq('plan_id', planId));
  const rows = items.map((item, i) => ({
    plan_id: planId,
    position: i + 1,
    exercise_id: item.exerciseId,
    sets: item.sets,
    value_min: item.min,
    value_max: item.max,
    weight_kg: item.weight,
    note: item.note?.trim() || null,
  }));
  if (rows.length) must(await db.from('plan_items').insert(rows));

  const plan = toPlan(must(await db.from('plans').select(PLAN_COLUMNS).eq('id', planId).single()));
  state.plans = [...state.plans.filter(p => p.id !== planId), plan].sort(byName);
  return plan;
}

export async function deletePlan(plan) {
  must(await db.from('plans').delete().eq('id', plan.id));
  state.plans = state.plans.filter(p => p !== plan);
  for (const training of state.trainings) if (training.planId === plan.id) training.planId = null;
}

export async function setTrainingPlan(training, planId) {
  await whenStored(training);
  must(await db.from('trainings').update({ plan_id: planId }).eq('id', training.id));
  training.planId = planId;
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
      sets: item.sets, min: item.min, max: item.max, weight_kg: item.weight, note: item.note,
    })),
  };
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
      min: intOrNull(i.min),
      max: intOrNull(i.max),
      weight: typeof i.weight_kg === 'number' && i.weight_kg >= 0 ? i.weight_kg : null,
      note: typeof i.note === 'string' ? i.note.slice(0, 200) : null,
    })),
  };
}

/** "4 × 6–8 · 20 kg", "3 sets", "30–45 s". Empty when there is no target. */
export function fmtTarget(item) {
  const time = exerciseById(item.exerciseId)?.measure === 'time';
  const range = item.min !== null && item.max !== null && item.max !== item.min ? `${item.min}–${item.max}`
    : item.min ?? item.max;
  const value = range === null ? '' : `${range}${time ? ' s' : ''}`;
  const parts = [];
  if (item.sets && value) parts.push(`${item.sets} × ${value}`);
  else if (item.sets) parts.push(`${item.sets} sets`);
  else if (value) parts.push(time ? value : `${value} reps`);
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
