import { $, $$, esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtShortDate } from '../format.js';
import { addDays, monthKey, sameDay, startOfWeek, weekDays, weekdayLetter } from '../dates.js';
import { state, currentTraining, visibleExercises } from '../data/state.js';
import { startTraining } from '../data/trainings.js';
import { setsByCategory, total } from '../stats.js';
import { colorVar, legend } from '../ui/parts.js';
import { go } from '../router.js';

const WEEKS = 8;
const MIN_SCALE = 30; // sets; keeps light days from filling the chart

function dayColumn(day, counts, max) {
  const categories = state.categories.filter(c => counts[c.id]);
  const segments = categories.map(c => `<div class="seg" style="${colorVar(c.id)};flex:${counts[c.id]} 0 0"></div>`);
  const tip = categories.map(c => `${esc(c.name)} ${counts[c.id]}`).join(' · ') || 'Rest day';
  return `<a class="col" href="#/history/${monthKey(day)}" aria-label="${day.toDateString()}: ${tip}">
    <div class="stack" style="height:${(total(counts) / max) * 100}%">${segments.join('')}</div>
    <div class="tip">${tip}</div>
  </a>`;
}

function weekSlide(monday) {
  const days = weekDays(monday);
  const counts = days.map(day => setsByCategory(state.trainings.filter(t => sameDay(t.start, day))));
  const max = Math.max(MIN_SCALE, ...counts.map(total));
  const range = `${fmtShortDate(days[0])} – ${fmtShortDate(days[6])}`;
  const label = sameDay(monday, startOfWeek(new Date())) ? `This week · ${range}` : range;
  const letters = days.map(day => `<span class="${sameDay(day, Date.now()) ? 'today' : ''}">${weekdayLetter(day)}</span>`);

  return `<div class="week">
    <div class="wk-range">
      <span class="mute small">${label}</span>
      <span><span class="num wk-total">${counts.map(total).reduce((a, b) => a + b)}</span> <span class="mute small">sets</span></span>
    </div>
    <div class="bars">${days.map((day, i) => dayColumn(day, counts[i], max)).join('')}</div>
    <div class="days">${letters.join('')}</div>
  </div>`;
}

export function render() {
  const thisWeek = startOfWeek(new Date());
  const mondays = Array.from({ length: WEEKS }, (_, i) => addDays(thisWeek, -7 * (WEEKS - 1 - i)));
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const dots = mondays.map((_, i) => `<i class="${i === WEEKS - 1 ? 'on' : ''}"></i>`).join('');

  return `<div class="top">
      <h1>Reps</h1>
      <span class="mute small">${today}</span>
      <a class="ic" href="#/settings" aria-label="Settings">${icon('gear')}</a>
    </div>
    <section class="card">
      <div class="wk-head"><h2>Weekly sets</h2><a href="#/history">History ›</a></div>
      <div class="weeks">${mondays.map(weekSlide).join('')}</div>
      ${legend()}
      <div class="pager-dots">${dots}</div>
    </section>
    <button class="big" data-act="start">${currentTraining() ? 'Continue' : 'Start'} training ${icon('chev', 28)}</button>
    <a class="sec" href="#/exercises">
      <span>${state.profile.isEditor ? 'Edit exercises' : 'Browse exercises'}</span>
      <span>${visibleExercises().length} ›</span>
    </a>
    <a class="sec" href="#/plans">
      <span>Training plans</span>
      <span>${state.plans.length} ›</span>
    </a>`;
}

export function mount(root) {
  const weeks = $('.weeks', root);
  weeks.scrollLeft = weeks.scrollWidth;
  weeks.addEventListener('scroll', () => {
    const page = Math.round(weeks.scrollLeft / weeks.clientWidth);
    $$('.pager-dots i', root).forEach((dot, i) => dot.classList.toggle('on', i === page));
  });
}

export const actions = {
  async start() {
    if (!currentTraining()) await startTraining();
    go('#/training');
  },
};
