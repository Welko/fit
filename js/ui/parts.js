// Small HTML snippets used on several screens.
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDuration, initials } from '../format.js';
import { state, categoryById, currentTraining } from '../data/state.js';
import { imageUrl } from '../data/images.js';
import { setsByCategory } from '../stats.js';

/** CSS declaration for a category's colour. */
export const colorVar = categoryId => `--c:${categoryById(categoryId).color}`;
export const dot = categoryId => `<i class="dot" style="${colorVar(categoryId)}"></i>`;

/** Page title. Sub-pages pass `backHref`: they get a back arrow, and the bar stays on screen. */
export function topBar(title, backHref = null, extra = '') {
  const back = backHref ? `<a class="ic" href="${backHref}" aria-label="Back">${icon('back')}</a>` : '';
  return `<div class="top${backHref ? ' sub' : ''}">${back}<h1>${title}</h1>${extra}</div>`;
}

/** Bottom navigation. The last tab starts a training, or shows the one running. */
export function navBar(hash, homeHref) {
  const training = currentTraining();
  const on = test => (test ? ' on' : '');
  const tab = (href, name, label, active) => `<a class="tab${on(active)}" href="${href}">${icon(name, 24)}<span>${label}</span></a>`;
  const go = training
    ? `<a class="tab go running${on(hash === '#/training')}" href="#/training" aria-label="Training in progress"><span class="gob"><span class="pulse"></span></span>${timer(training.start)}</a>`
    : '<a class="tab go" href="#/training" data-start aria-label="Start training"><span class="gob">' + icon('play', 26) + '</span><span>Start</span></a>';
  return `<nav class="nav">
    ${tab(homeHref, 'home', 'Home', !/^#\/(exercises|plans|training$)/.test(hash))}
    ${tab('#/exercises', 'dumbbell', 'Exercises', hash.startsWith('#/exercises'))}
    ${tab('#/plans', 'list', 'Plans', hash.startsWith('#/plans'))}
    ${go}
  </nav>`;
}

/** Photo, or initials on the category colour. `src` overrides the stored photo. */
export function thumb(exercise, { large = false, src = imageUrl(exercise.imagePath) } = {}) {
  // Lazy: only images on screen are fetched; sw.js keeps each one on the phone after the first download.
  const content = src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" crossorigin="anonymous">` : esc(initials(exercise.name || '?'));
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

/** One ring per category with a goal: sets done this week out of the goal. */
export function goalRings(trainings) {
  const done = setsByCategory(trainings);
  const rings = state.categories.filter(c => state.goals[c.id]).map(c => {
    const goal = state.goals[c.id];
    const n = done[c.id] ?? 0;
    return `<span class="goal${n >= goal ? ' met' : ''}" style="${colorVar(c.id)};--p:${Math.min(100, (100 * n) / goal)}" title="${esc(c.name)} ${n} of ${goal} sets">
      <span>${n}</span><span>${goal}</span></span>`;
  });
  return rings.length ? `<span class="goals">${rings.join('')}</span>` : '';
}

/** Category colours; `categories` narrows it to some. */
export function legend(className = '', categories = state.categories) {
  const items = categories.map(c => `<span>${dot(c.id)}${esc(c.name)}</span>`);
  return `<div class="legend ${className}">${items.join('')}</div>`;
}

/** Counts up from `since`; see tickTimers. */
export const timer = since => `<span data-timer="${since}">${fmtDuration(Date.now() - since)}</span>`;

export function tickTimers() {
  for (const el of document.querySelectorAll('[data-timer]')) {
    el.textContent = fmtDuration(Date.now() - Number(el.dataset.timer));
  }
}


/** A plan's icon text on its colour. */
export function planThumb(plan, { large = false } = {}) {
  return `<div class="th${large ? ' lg' : ''}" style="--c:${esc(plan.color)}">${esc(plan.abbr || '?')}</div>`;
}
