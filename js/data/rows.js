// Conversion between database rows and the objects the app works with.

export const EXERCISE_COLUMNS = 'id, name, category_id, measure, image_path, archived';
export const ITEM_COLUMNS = 'id, client_id, position, kind, exercise_id, break_seconds, break_started_at, started_at, ended_at, note';
export const SET_COLUMNS = 'id, client_id, position, value, weight_kg, continues, is_break';
export const TRAINING_COLUMNS = `id, client_id, revision, archived, started_at, ended_at, note, plan_id, counts_previous_week, training_items(${ITEM_COLUMNS}, sets(${SET_COLUMNS}))`;
export const PLAN_ITEM_COLUMNS = 'id, position, exercise_id, sets, sets_max, value_min, value_max, weight_kg, note';
export const PLAN_COLUMNS = `id, client_id, name, abbr, color, note, plan_items(${PLAN_ITEM_COLUMNS})`;

export const toMs = timestamp => (timestamp ? Date.parse(timestamp) : null);
export const toIso = ms => (ms === null ? null : new Date(ms).toISOString());

const byPosition = (a, b) => a.position - b.position;

export const toCategory = row => ({
  id: row.id,
  name: row.name,
  color: row.color,
});

export const toExercise = row => ({
  id: row.id,
  name: row.name,
  categoryId: row.category_id,
  measure: row.measure,
  imagePath: row.image_path,
  archived: row.archived,
});

export const toSet = row => ({
  id: row.id,
  clientId: row.client_id,
  position: row.position,
  value: row.value,
  weight: row.weight_kg === null ? null : Number(row.weight_kg),
  continues: row.continues,
  isBreak: row.is_break, // a break between sets: value is in seconds
});

export const toItem = row => ({
  id: row.id,
  clientId: row.client_id,
  position: row.position,
  kind: row.kind,
  exerciseId: row.exercise_id,
  breakSeconds: row.break_seconds,
  breakStartedAt: toMs(row.break_started_at),
  start: toMs(row.started_at), // exercises only
  end: toMs(row.ended_at),
  note: row.note,
  sets: (row.sets ?? []).sort(byPosition).map(toSet),
});

export const toTraining = row => ({
  id: row.id,
  clientId: row.client_id,
  revision: row.revision ?? 0, // goes up with every save (0019); a newer one means: reload
  archived: Boolean(row.archived),
  prevWeek: Boolean(row.counts_previous_week), // counts towards the week before (0022)
  start: toMs(row.started_at),
  end: toMs(row.ended_at),
  note: row.note,
  planId: row.plan_id,
  items: (row.training_items ?? []).sort(byPosition).map(toItem),
});

const numberOrNull = value => (value === null ? null : Number(value));

export const toPlanItem = row => ({
  exerciseId: row.exercise_id,
  sets: row.sets,
  setsMax: row.sets_max,
  min: row.value_min,
  max: row.value_max,
  weight: numberOrNull(row.weight_kg),
  note: row.note,
});

export const toPlan = row => ({
  id: row.id,
  clientId: row.client_id, // made where the plan was made (0020), so saving it twice never makes two
  name: row.name,
  abbr: row.abbr,
  color: row.color,
  note: row.note,
  items: (row.plan_items ?? []).sort(byPosition).map(toPlanItem),
});
