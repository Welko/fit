import { icon } from '../icons.js';
import { state } from '../data/state.js';
import { topBar } from '../ui/parts.js';
import { exerciseGrid } from '../ui/exercise-grid.js';

export function render() {
  const newButton = state.profile.isEditor ? `<a class="btn ink" href="#/exercises/new">${icon('plus', 18)} New</a>` : '';
  return topBar('Exercises', '#/', newButton) + exerciseGrid({ href: e => `#/exercises/${e.id}` });
}
