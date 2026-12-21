import { state, exerciseById } from './data/state.js';
import { loggedSets, setNumbers } from './data/trainings.js';
import { addDays, isoWeek, startOfWeek } from './dates.js';

const WEEK = 6048e5;

export const total = counts => Object.values(counts).reduce((a, b) => a + b, 0);

export const exerciseItems = (training, exerciseId) =>
  training.items.filter(item => item.kind === 'exercise' && (exerciseId === undefined || item.exerciseId === exerciseId));

/** The Monday of the week whose goals a training counts towards: its own, or the one before. */
export function goalWeek(training) {
  const monday = startOfWeek(new Date(training.start));
  return training.prevWeek ? addDays(monday, -7) : monday;
}

/** The trainings counting towards the goals of the week starting on `monday`. */
export const goalTrainings = monday => state.trainings.filter(t => !t.archived && goalWeek(t).getTime() === monday.getTime());

/** Logged sets per category id. */
export function setsByCategory(trainings) {
  const counts = {};
  for (const item of trainings.flatMap(t => exerciseItems(t))) {
    const sets = setNumbers(loggedSets(item)).filter(n => n !== null).length;
    const categoryId = exerciseById(item.exerciseId).categoryId;
    if (sets) counts[categoryId] = (counts[categoryId] ?? 0) + sets;
  }
  return counts;
}

/** Sets of this exercise in the latest training before this one, shown as hints. */
export function previousSets(exerciseId, training) {
  const previous = state.trainings.find(t => t.start < training.start && exerciseItems(t, exerciseId).length);
  return previous ? exerciseItems(previous, exerciseId).flatMap(loggedSets) : [];
}

/**
 * One value per week for one exercise. `range` is 'year' or 'max'.
 * metric 'max': heaviest weight, or the best single set if never weighted.
 * metric 'volume': reps × kg, or total reps or seconds if never weighted.
 */
export function weeklySeries(exerciseId, range, metric) {
  const trainings = state.trainings.filter(t => exerciseItems(t, exerciseId).length);
  const setsIn = training => exerciseItems(training, exerciseId).flatMap(loggedSets);
  const weighted = trainings.flatMap(setsIn).some(set => set.weight > 0);
  const volume = set => set.value * (weighted ? (set.weight ?? 0) : 1);

  const thisWeek = startOfWeek(new Date());
  const firstWeek = startOfWeek(new Date(Math.min(Date.now(), ...trainings.map(t => t.start))));
  const weeks = range === 'year' ? 52 : Math.max(2, Math.round((thisWeek - firstWeek) / WEEK) + 1);

  const rows = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const from = addDays(thisWeek, -7 * i);
    const to = addDays(from, 7);
    const sets = trainings.filter(t => t.start >= from && t.start < to).flatMap(setsIn);
    const value = !sets.length ? null
      : metric === 'max' ? Math.max(...sets.map(set => (weighted ? (set.weight ?? 0) : set.value)))
      : sets.reduce((sum, set) => sum + volume(set), 0);
    rows.push({ from, week: isoWeek(from), value });
  }

  const max = metric === 'max';
  if (weighted) return { rows, unit: 'kg', label: max ? 'Max weight' : 'Volume (reps × kg)' };
  if (exerciseById(exerciseId).measure === 'time') return { rows, unit: 's', label: max ? 'Longest set' : 'Total time' };
  return { rows, unit: 'reps', label: max ? 'Most reps in a set' : 'Total reps' };
}
