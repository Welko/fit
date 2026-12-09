import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDay } from '../format.js';
import { addDays, isoWeek, monthKey, monthStart, sameDay, startOfWeek, weekDays, weekdayLetter } from '../dates.js';
import { state, currentTraining } from '../data/state.js';
import { setsByCategory, total } from '../stats.js';
import { colorVar, legend, topBar } from '../ui/parts.js';

// One page per month. A week spanning two months shows in full under both.
const MIN_SCALE = 20;
const monthIndex = date => date.getFullYear() * 12 + date.getMonth();

function boxes(counts, max) {
  const items = state.categories
    .filter(c => counts[c.id])
    .map(c => `<span class="box" style="${colorVar(c.id)};flex:${counts[c.id]} 1 0" title="${esc(c.name)} ${counts[c.id]}">${counts[c.id]}</span>`);
  return `<span class="track"><span class="boxes" style="width:${(total(counts) / max) * 100}%">${items.join('')}</span></span>`;
}

function dayRows(day, trainings, max) {
  const today = sameDay(day, Date.now()) ? ' today' : '';
  const letter = weekdayLetter(day);
  const date = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (!trainings.length) return `<div class="hday"><span class="hl${today}">${letter}</span><span class="hd">${date}</span></div>`;

  return trainings.map((training, i) => `<a class="hday" href="#/trainings/${training.id}" aria-label="${fmtDay(training.start)}">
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
  const head = topBar('History', '#/', `<a class="btn" href="#/progress">${icon('line', 20)} Progress</a>`);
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
      <h2 class="wkt">Week ${week.number}</h2>
      <div class="wkbody">${week.days.map((day, i) => dayRows(day, week.trainings[i], max)).join('')}</div>
    </section>`);
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const up = currentTraining() ? ' up' : '';

  return `${head}
    <div class="mhead">
      ${monthLink(months[index + 1], 'back', 'Earlier month')}
      <h2>${title}</h2>
      ${monthLink(months[index - 1], 'chev', 'Later month')}
    </div>
    ${sections.join('')}
    ${legend(`lfix${up}`)}
    <div class="lfix-space${up}"></div>`;
}
