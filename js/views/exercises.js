import { icon } from '../icons.js';
import { state } from '../data/state.js';
import { setFavourite } from '../data/exercises.js';
import { topBar } from '../ui/parts.js';
import { exerciseGrid } from '../ui/exercise-grid.js';
import { refresh } from '../router.js';

// Everyone can star exercises here; editors also open them to edit.
export function render() {
  const editor = state.profile.isEditor;
  const newButton = editor ? `<a class="btn ink" href="#/exercises/new">${icon('plus', 18)} New</a>` : '';
  const grid = exerciseGrid({ href: editor ? e => `#/exercises/${e.id}` : null, stars: true });
  return topBar(editor ? 'Edit exercises' : 'Browse exercises', '#/', newButton) + grid;
}

export const actions = {
  async favourite(el) {
    const id = Number(el.dataset.id);
    await setFavourite(id, !state.favourites.has(id));
    refresh();
  },
};
