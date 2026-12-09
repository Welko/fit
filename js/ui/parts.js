// Small HTML snippets used on several screens.
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDuration, fmtTime, initials, plural } from '../format.js';
import { state, categoryById, categoryColor, currentTraining } from '../data/state.js';
import { imageUrl } from '../data/images.js';

/** CSS declaration for a category's colour. */
export const colorVar = categoryId => `--c:${categoryColor(categoryById(categoryId))}`;
export const dot = categoryId => `<i class="dot" style="${colorVar(categoryId)}"></i>`;

export function topBar(title, backHref = '#/', extra = '') {
  return `<div class="top">
    <a class="ic" href="${backHref}" aria-label="Back">${icon('back')}</a>
    <h1>${title}</h1>${extra}
  </div>`;
}

/** Photo, or initials on the category colour. `src` overrides the stored photo. */
export function thumb(exercise, { large = false, src = imageUrl(exercise.imagePath) } = {}) {
  const content = src ? `<img src="${esc(src)}" alt="">` : esc(initials(exercise.name || '?'));
  const full = src ? ` data-full="${esc(src)}" data-name="${esc(exercise.name)}"` : '';
  return `<div class="th${large ? ' lg' : ''}" style="${colorVar(exercise.categoryId)}"${full}>${content}</div>`;
}

export function categoryChip(categoryId) {
  return `<div class="chips"><span>${dot(categoryId)}${esc(categoryById(categoryId).name)}</span></div>`;
}

/** "Chest 6  Back 4" in category order. */
export function countChips(counts) {
  const chips = state.categories.filter(c => counts[c.id]).map(c => `<span>${dot(c.id)}${esc(c.name)} ${counts[c.id]}</span>`);
  return `<div class="chips">${chips.join('')}</div>`;
}

export function legend(className = '') {
  const items = state.categories.map(c => `<span>${dot(c.id)}${esc(c.name)}</span>`);
  return `<div class="legend ${className}">${items.join('')}</div>`;
}

/** Counts up from `since`; see tickTimers. */
export const timer = since => `<span data-timer="${since}">${fmtDuration(Date.now() - since)}</span>`;

export function tickTimers() {
  for (const el of document.querySelectorAll('[data-timer]')) {
    el.textContent = fmtDuration(Date.now() - Number(el.dataset.timer));
  }
}

export function liveBar() {
  const training = currentTraining();
  const exercises = training.items.filter(item => item.kind === 'exercise').length;
  return `<a class="live" href="#/training">
    <span class="pulse"></span>
    <span><strong>Training in progress</strong><br>
      <span class="sub">${plural(exercises, 'exercise')} · started ${fmtTime(training.start)}</span></span>
    <b>${timer(training.start)}</b>
  </a>`;
}

/** A plan's abbreviation on its colour. */
export function planThumb(plan, { large = false } = {}) {
  return `<div class="th${large ? ' lg' : ''}" style="--c:${esc(plan.color)}">${esc(plan.abbr || '?')}</div>`;
}
