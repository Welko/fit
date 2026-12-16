import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDay, plural } from '../format.js';
import { addDays, isoWeek, monthKey, monthStart, sameDay, startOfWeek, weekDays, weekdayLetter } from '../dates.js';
import { keyOf, state } from '../data/state.js';
import { setsByCategory, total } from '../stats.js';
import { colorVar, legend, topBar } from '../ui/parts.js';
import { go, refresh } from '../router.js';
import { issueLines, unresolved } from '../data/issues.js';
import { describe, failed } from '../data/outbox.js';
import { openIssues } from '../ui/issues-sheet.js';

// One page per month. A week spanning two months shows in full under both.
const MIN_SCALE = 20;
const monthIndex = date => date.getFullYear() * 12 + date.getMonth();

/** Each box is exactly as wide as its sets on the month's scale (less the 2 px gap), so a set has the same width everywhere. */
function boxes(counts, max) {
  const items = state.categories
    .filter(c => counts[c.id])
    .map(c => `<span class="box" style="${colorVar(c.id)};width:calc(${(counts[c.id] / max) * 100}% - 2px)" title="${esc(c.name)} ${counts[c.id]}"><span>${counts[c.id]}</span></span>`);
  return `<span class="track">${items.join('')}</span>`;
}

/** One ring per category with a goal: sets done this week out of the goal. */
function goalRings(trainings) {
  const done = setsByCategory(trainings);
  const rings = state.categories.filter(c => state.goals[c.id]).map(c => {
    const goal = state.goals[c.id];
    const n = done[c.id] ?? 0;
    return `<span class="goal${n >= goal ? ' met' : ''}" style="${colorVar(c.id)};--p:${Math.min(100, (100 * n) / goal)}" title="${esc(c.name)} ${n} of ${goal} sets">
      <span>${n}</span><span>${goal}</span></span>`;
  });
  return rings.length ? `<span class="goals">${rings.join('')}</span>` : '';
}

function dayRows(day, trainings, max) {
  const today = sameDay(day, Date.now()) ? ' today' : '';
  const letter = weekdayLetter(day);
  const date = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const mark = today ? ' data-today' : '';
  if (!trainings.length) return `<div class="hday"${mark}><span class="hl${today}">${letter}</span><span class="hd">${date}</span></div>`;

  return trainings.map((training, i) => `<a class="hday"${i ? '' : mark} href="#/trainings/${keyOf(training)}" aria-label="${fmtDay(training.start)}">
      <span class="hl${today}">${i ? '' : letter}</span><span class="hd">${i ? '' : date}</span>
      ${boxes(setsByCategory([training]), max)}
      ${training.end === null ? '<span class="pulse"></span>' : ''}
    </a>`).join('');
}

function monthLink(key, iconName, label) {
  return key
    ? `<a class="ic" href="#/history/${key}" aria-label="${label}">${icon(iconName)}</a>`
    : `<button class="ic" disabled aria-label="${label}">${icon(iconName)}</button>`;
}

export function render(param) {
  const crown = state.profile.isAdmin ? `<a class="ic" href="#/admin" aria-label="Admin">${icon('crown')}</a>` : '';
  const head = topBar('Home', null, `${crown}<button class="ic" data-act="today" aria-label="Today">${icon('today')}</button>
    <a class="ic" href="#/progress" aria-label="Progress">${icon('line')}</a>
    <a class="ic" href="#/settings" aria-label="Settings">${icon('gear')}</a>`);
  const months = [...new Set(state.trainings.map(t => monthKey(new Date(t.start))))]; // newest first
  if (!months.length) return `${head}<p class="mute">No trainings yet.</p>`;

  const key = months.includes(param) ? param : months[0];
  const index = months.indexOf(key);
  const first = monthStart(key);
  const now = new Date();

  const weeks = [];
  for (let monday = startOfWeek(first); monthIndex(monday) <= monthIndex(first) && monday <= now; monday = addDays(monday, 7)) {
    const days = weekDays(monday).filter(day => day <= now);
    const trainings = days.map(day => state.trainings.filter(t => sameDay(t.start, day)).reverse());
    weeks.push({ number: isoWeek(monday), days, trainings }); // oldest week first, like the days
  }
  const max = Math.max(MIN_SCALE, ...weeks.flatMap(w => w.trainings.flat()).map(t => total(setsByCategory([t]))));

  const sections = weeks.map(week => `<section class="wkg">
      <div class="wkt"><h2>Week ${week.number}</h2>${goalRings(week.trainings.flat())}</div>
      <div class="wkbody">${week.days.map((day, i) => dayRows(day, week.trainings[i], max)).join('')}</div>
    </section>`);
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return `${head}
    ${issueWarning()}
    <div class="mhead">
      ${monthLink(months[index + 1], 'back', 'Earlier month')}
      <h2>${title}</h2>
      ${monthLink(months[index - 1], 'chev', 'Later month')}
    </div>
    ${sections.join('')}
    ${legend('lfix')}
    <div class="lfix-space"></div>`;
}

/** The latest unresolved sync issue, as a warning that opens the list. */
function issueWarning() {
  const issue = unresolved()[0];
  const refused = failed()[0];
  if (!issue && refused) {
    return `<button class="wwarn" data-act="issues">${icon('warn', 24, 'w')}
    <span class="t"><span class="name">Some changes weren’t saved</span><br><span class="mute small">${esc(describe(refused).replace(/^./, c => c.toUpperCase()))}</span></span>
    ${icon('chev', 20, 'chv')}</button>`;
  }
  if (!issue) return '';
  const n = issueLines(issue).lines.length;
  const what = n ? `${plural(n, 'set')} need${n === 1 ? 's' : ''} adding by hand` : 'needs a look';
  return `<button class="wwarn" data-act="issues">${icon('warn', 24, 'w')}
    <span class="t"><span class="name">Some changes weren’t saved</span><br><span class="mute small">${fmtDay(issue.start ?? issue.created)} · ${what}</span></span>
    ${icon('chev', 20, 'chv')}</button>`;
}

export const actions = {
  issues() {
    openIssues({ all: false, onClose: () => refresh() });
  },
  /** Shows the current month and scrolls to today. */
  today() {
    const key = monthKey(new Date());
    const months = new Set(state.trainings.map(t => monthKey(new Date(t.start))));
    go(months.has(key) ? `#/history/${key}` : '#/');
    setTimeout(() => document.querySelector('[data-today]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  },
};
