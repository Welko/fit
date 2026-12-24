import { state, exerciseById } from './data/state.js';
import { loggedSets, setNumbers } from './data/trainings.js';
import { addDays, startOfWeek } from './dates.js';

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
