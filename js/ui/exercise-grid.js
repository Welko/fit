import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { state, visibleExercises } from '../data/state.js';
import { dot, thumb } from './parts.js';
import { openSheet } from './dialog.js';
import { mountStats, statsCard } from './exercise-stats.js';
import { goAsking } from '../router.js';

/**
 * Favourites first, then all exercises by category.
 * Tiles are links when `href` is given, buttons with data-pick when `pick`
 * is set, otherwise plain. Favourites carry a small star.
 */
export function exerciseGrid({ href = null, selected = null, pick = false } = {}) {
  const tile = exercise => {
    const inner = `${thumb(exercise)}<span>${esc(exercise.name)}</span>`;
    const target = href ? `<a href="${href(exercise)}">${inner}</a>`
      : pick ? `<button data-pick="${exercise.id}">${inner}</button>`
      : `<div>${inner}</div>`;
    const fav = state.favourites.has(exercise.id) ? ' fav' : '';
    return `<div class="pick${exercise.id === selected ? ' on' : ''}${fav}">${target}</div>`;
  };
  const grid = list => `<div class="grid4">${list.map(tile).join('')}</div>`;

  const byCategory = state.categories.map(category => ({
    category,
    exercises: visibleExercises().filter(e => e.categoryId === category.id),
  }));
  const favourites = byCategory.flatMap(group => group.exercises).filter(e => state.favourites.has(e.id));

  const favouriteBox = favourites.length
    ? `<section class="favbox"><h3>${icon('star', 18, 'filled')}Favourites</h3>${grid(favourites)}</section><h3>All exercises</h3>`
    : '';
  const groups = byCategory
    .filter(group => group.exercises.length)
    .map(({ category, exercises }) => `<div class="cat">${dot(category.id)}${esc(category.name)}</div>${grid(exercises)}`);

  return `<div class="exl">${favouriteBox}${groups.join('')}</div>`;
}

/** Resolves with the picked exercise id, or null if the sheet was dismissed. */
export function pickExercise() {
  return new Promise(resolve => {
    openSheet('Add exercise', exerciseGrid({ pick: true }), {
      onClick(ev, close) {
        const tile = ev.target.closest('[data-pick]');
        if (tile) close(Number(tile.dataset.pick));
      },
      onClose: resolve,
    });
  });
}

/**
 * The exercise's photo, name and progress, then the list to pick another one.
 * Resolves with its id, or null. A training tapped in the progress closes the
 * sheet and opens it.
 */
export function pickSwap(exercise) {
  return new Promise(resolve => {
    const html = `<div class="swaphead">${thumb(exercise, { large: true })}</div>
      ${statsCard(exercise.id)}
      <h3 class="swapq">Change this exercise</h3>
      ${exerciseGrid({ pick: true, selected: exercise.id })}`;
    openSheet(exercise.name, html, {
      onClick(ev, close) {
        const link = ev.target.closest('a[href^="#"]');
        if (link) {
          ev.preventDefault();
          close();
          goAsking(link.getAttribute('href'));
          return;
        }
        const tile = ev.target.closest('[data-pick]');
        if (tile) close(Number(tile.dataset.pick));
      },
      onClose: resolve,
    });
    mountStats([...document.querySelectorAll('.scrim .sheet')].at(-1));
  });
}
