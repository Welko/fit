// The plan file format as a short text, for a person or an AI agent that turns a
// written workout into a file to import. Made when downloaded, so the exercise
// list is the current one.
import { state, visibleExercises } from './state.js';

function example() {
  const pick = (name, measure) => state.exercises.find(e => e.name === name)?.name
    ?? visibleExercises().find(e => e.measure === measure)?.name ?? name;
  return JSON.stringify({
    reps_plan: 1,
    name: 'Push day',
    abbr: 'P',
    color: '#257de0',
    note: 'Rest 2 min between sets',
    items: [
      { exercise: pick('Bench press (barbell)', 'reps'), sets: 4, min: 6, max: 8, weight_kg: 20, note: 'Pause at the bottom' },
      { exercise: pick('Plank', 'time'), sets: 3, min: 45 },
    ],
  }, null, 2);
}

function exerciseList() {
  return state.categories.map(c => {
    const names = visibleExercises().filter(e => e.categoryId === c.id)
      .map(e => `- ${e.name}${e.measure === 'time' ? ' (seconds)' : ''}`);
    return names.length ? `${c.name}\n${names.join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
}

export function planFormatText() {
  return `# Reps plan file

How to write a training plan as a file that the Reps app can import
(Plans → Import plan file). Turn a written workout into one JSON file per plan.

## Example

${example()}

## The plan

- reps_plan: always 1
- name: the plan's name (up to 60 characters)
- abbr: 1 or 2 characters shown as its icon, e.g. "A" or "🦵" (optional)
- color: icon colour as "#rrggbb" (optional)
- note: a note for the whole plan (optional)
- items: the exercises, in order

## Each exercise

- exercise: the name, copied exactly from the list below
- sets: number of sets. For a range like "3–4 sets": sets 3, sets_max 4
- min, max: reps per set, e.g. "8–12 reps" → min 8, max 12; "10 reps" → min 10.
  For exercises marked (seconds), these are seconds: "1 min" → 60
- weight_kg: weight in kg. Barbell: the weight on each side. Cable machine: the number on the stack
- note: a short tip (up to 200 characters)

Leave out anything the workout doesn't say. All numbers are whole numbers, except weight_kg.

## Rules

- Use only exercise names from the list. If an exercise has no match, don't guess:
  list the missing ones, so they can be added in the app first (Exercises → New).
- The same exercise may appear more than once.
- Give back only the JSON, saved as a .json file.

## Exercises

${exerciseList()}
`;
}
