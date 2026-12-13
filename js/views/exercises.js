import { icon } from '../icons.js';
import { topBar } from '../ui/parts.js';
import { exerciseGrid } from '../ui/exercise-grid.js';

// Everyone can add exercises and star them; editors edit all, others the ones they added.
export function render() {
  const newButton = `<a class="btn ink" href="#/exercises/new">${icon('plus', 18)} New</a>`;
  const grid = exerciseGrid({ href: e => `#/exercises/${e.id}` });
  return topBar('Exercises', null, newButton) + grid;
}
