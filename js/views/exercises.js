import { icon } from '../icons.js';
import { state } from '../data/state.js';
import { topBar } from '../ui/parts.js';
import { exerciseGrid } from '../ui/exercise-grid.js';

// Editors open an exercise to edit it; everyone can open it to star it.
export function render() {
  const editor = state.profile.isEditor;
  const newButton = editor ? `<a class="btn ink" href="#/exercises/new">${icon('plus', 18)} New</a>` : '';
  const grid = exerciseGrid({ href: e => `#/exercises/${e.id}` });
  return topBar(editor ? 'Edit exercises' : 'Browse exercises', '#/', newButton) + grid;
}
