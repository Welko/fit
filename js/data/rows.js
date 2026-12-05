// Conversion between database rows and the objects the app works with.

export const EXERCISE_COLUMNS = 'id, name, category_id, measure, image_path, archived';
export const ITEM_COLUMNS = 'id, position, kind, exercise_id, break_seconds, break_started_at, note';
export const SET_COLUMNS = 'id, position, value, weight_kg, continues';
export const TRAINING_COLUMNS = `id, started_at, ended_at, note, training_items(${ITEM_COLUMNS}, sets(${SET_COLUMNS}))`;

export const toMs = timestamp => (timestamp ? Date.parse(timestamp) : null);
export const toIso = ms => (ms === null ? null : new Date(ms).toISOString());

const byPosition = (a, b) => a.position - b.position;

export const toCategory = row => ({
  id: row.id,
  name: row.name,
  color: row.color,
  colorCb: row.color_cb,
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
  position: row.position,
  value: row.value,
  weight: row.weight_kg === null ? null : Number(row.weight_kg),
  continues: row.continues,
});

export const toItem = row => ({
  id: row.id,
  position: row.position,
  kind: row.kind,
  exerciseId: row.exercise_id,
  breakSeconds: row.break_seconds,
  breakStartedAt: toMs(row.break_started_at),
  note: row.note,
  sets: (row.sets ?? []).sort(byPosition).map(toSet),
});

export const toTraining = row => ({
  id: row.id,
  start: toMs(row.started_at),
  end: toMs(row.ended_at),
  note: row.note,
  items: (row.training_items ?? []).sort(byPosition).map(toItem),
});
