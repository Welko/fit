// An exercise's progress, on its page (Exercises → an exercise) and when
// changing an exercise in a training or plan (ui/exercise-grid.js pickSwap).
//
// Three views: Trainings (zoomed in), 1 year and Max (weekly, as a line).
// Trainings has a column per training, newest on the right, scrolled left for
// older ones (drawn BATCH at a time as they come near). Each column shows the
// training's sets as dots at the height of their weight (reps, or time, for
// exercises without weight); a set and the rows continuing it are one dot at
// its largest weight, and a number in a dot counts the sets at that weight.
// A line joins each training's heaviest dot. Below, the sets as on the
// training's own page; tapping a column opens it.
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { state, exerciseById, keyOf } from '../data/state.js';
import { filledRows, loggedSets, setNumbers } from '../data/trainings.js';
import { weeklySeries } from '../stats.js';
import { fmtDay, fmtK, fmtSeconds, fmtValue } from '../format.js';
import { colorVar } from './parts.js';
import { drawLineChart, niceStep, timeStep } from './line-chart.js';

let range = 'trainings'; // 'trainings', 'year' (52 weeks) or 'max'
let metric = 'max'; // weekly views: 'max' or 'volume'
const BATCH = 20; // columns drawn at a time
const PLOT = 210; // px: height of the dots' area
const PAD = 14; // px above the highest and below the lowest grid line

/** The card, to put in a page or sheet; mountStats draws its chart once it is in the document. */
export function statsCard(exerciseId) {
  const exercise = exerciseById(exerciseId);
  if (!exercise) return '';
  const button = (value, text) => `<button data-stats-range="${value}" class="${range === value ? 'on' : ''}">${text}</button>`;
  const ranges = `<div class="seg3">${button('trainings', 'Trainings')}${button('year', '1 year')}${button('max', 'Max')}</div>`;
  return `<section class="card exstats" data-stats="${exercise.id}" style="${colorVar(exercise.categoryId)}">
    ${range === 'trainings' ? trainingsView(exercise, ranges) : weeklyView(exercise, ranges)}
  </section>`;
}

function weeklyView(exercise, ranges) {
  const { rows, unit, label } = weeklySeries(exercise.id, range, metric);
  const last = rows.findLast(row => row.value !== null);
  const button = (value, text) => `<button data-stats-metric="${value}" class="${metric === value ? 'on' : ''}">${text}</button>`;
  const hero = last
    ? `<div class="hero"><span class="num">${unit === 's' ? fmtSeconds(last.value) : last.value.toLocaleString()}</span><span class="mute small">${unit === 's' ? '' : unit} in week ${last.week}</span></div>`
    : '<p class="mute">No sets logged in this range.</p>';
  return `<div class="name">Progress</div><div class="mute small">${label}</div>
    ${ranges}
    <div class="seg2 metric">${button('max', 'Max')}${button('volume', 'Volume')}</div>
    ${hero}
    <div class="fig"><svg class="plot" role="img" aria-label="Weekly ${label} for ${esc(exercise.name)}"></svg><div class="ptip"></div></div>`;
}

// The Trainings view

/** Trainings with logged sets of the exercise, newest first, as columns; and the height of each dot. */
function columnsOf(exercise) {
  const itemsIn = t => t.items.filter(i => i.kind === 'exercise' && i.exerciseId === exercise.id);
  const trainings = state.trainings.filter(t => itemsIn(t).some(i => loggedSets(i).length));
  const weighted = trainings.some(t => itemsIn(t).some(i => loggedSets(i).some(s => s.weight > 0)));
  const columns = trainings.map(t => {
    const rows = [];
    const groups = []; // a set with the rows continuing it
    for (const item of itemsIn(t)) {
      const filled = filledRows(item);
      const numbers = setNumbers(filled);
      filled.forEach((set, i) => {
        rows.push({ set, number: numbers[i] });
        if (set.isBreak || set.value === null) return;
        const v = weighted ? set.weight ?? 0 : set.value;
        if (set.continues && groups.length) groups[groups.length - 1] = Math.max(groups.at(-1), v);
        else groups.push(v);
      });
    }
    const dots = new Map(); // height → sets
    for (const v of groups) dots.set(v, (dots.get(v) ?? 0) + 1);
    return { training: t, rows, dots, top: Math.max(...groups) };
  });
  return { columns, weighted, timed: exercise.measure === 'time' };
}

/** The axis: round steps from below the lowest to above the highest dot. */
function scaleOf({ columns, timed }) {
  const values = columns.flatMap(c => [...c.dots.keys()]);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const step = timed ? timeStep(Math.max(hi - lo, 15)) : niceStep(Math.max(hi - lo, 2));
  lo = Math.max(0, Math.floor((lo - step / 2) / step) * step);
  hi = Math.ceil((hi + step / 2) / step) * step;
  const y = v => PAD + (PLOT - 2 * PAD) * (1 - (v - lo) / (hi - lo));
  const ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  return { y, ticks, label: v => (timed ? fmtSeconds(Math.round(v)) : fmtK(v)) };
}

function trainingsView(exercise, ranges) {
  const data = columnsOf(exercise);
  const label = data.weighted ? 'Heaviest set of each training' : data.timed ? 'Longest set of each training' : 'Most reps in a set, each training';
  const head = `<div class="name">Progress</div><div class="mute small">${label}</div>${ranges}`;
  if (!data.columns.length) return `${head}<p class="mute">No sets logged yet.</p>`;
  const scale = scaleOf(data);
  const shown = data.columns.slice(0, BATCH).reverse(); // oldest on the left
  return `${head}
    <div class="zoom">
      <div class="zaxis">${scale.ticks.map(v => `<span style="top:${scale.y(v)}px">${scale.label(v)}</span>`).join('')}</div>
      <div class="zscroll"><div class="zrow">
        ${scale.ticks.map(v => `<i class="zgrid" style="top:${scale.y(v)}px"></i>`).join('')}
        <svg class="zline" height="${PLOT}"><path/></svg>
        ${shown.map(c => columnHtml(c, data, exercise, scale)).join('')}
      </div></div>
      <div class="zfade"></div>
      <button class="zolder" data-stats-older hidden>${icon('back', 16)}Older</button>
    </div>`;
}

function columnHtml(column, data, exercise, scale) {
  const dots = [...column.dots].map(([v, n]) => `<i class="zdot${n > 1 ? ' n' : ''}${v === column.top ? ' peak' : ''}" style="top:${scale.y(v)}px">${n > 1 ? n : ''}</i>`).join('');
  const rows = column.rows.map(({ set, number }) => {
    if (set.isBreak) return `<div><span></span><span class="rest">${fmtSeconds(set.value)} rest</span></div>`;
    const value = fmtValue(set.value, exercise.measure);
    const text = set.weight !== null ? `${value}<i>×</i>${set.weight}<i>kg</i>` : exercise.measure === 'time' ? value : `${value}<i> reps</i>`;
    return `<div><span class="k">${number ?? ''}</span><b>${text}</b></div>`;
  }).join('');
  const t = column.training;
  const href = t.end === null ? '#/training' : `#/trainings/${keyOf(t)}`;
  return `<a class="zcol" href="${href}" data-at="${data.columns.indexOf(column)}">
    <div class="zplot">${dots}</div>
    <span class="zdate">${fmtDay(t.start)}</span>
    <div class="zl">${rows}</div>
  </a>`;
}

/** The line through each column's heaviest dot, from where the dots are laid out. */
function drawLine(zoom) {
  const row = zoom.querySelector('.zrow');
  const svg = row.querySelector('.zline');
  const base = row.getBoundingClientRect();
  const points = [...row.querySelectorAll('.zdot.peak')].map(dot => {
    const r = dot.getBoundingClientRect();
    return `${(r.left + r.width / 2 - base.left).toFixed(1)},${(r.top + r.height / 2 - base.top).toFixed(1)}`;
  });
  svg.setAttribute('width', row.scrollWidth);
  svg.firstElementChild.setAttribute('d', points.length ? `M${points.join('L')}` : '');
}

function mountTrainings(card) {
  const zoom = card.querySelector('.zoom');
  if (!zoom) return;
  const exercise = exerciseById(Number(card.dataset.stats));
  const data = columnsOf(exercise);
  const scale = scaleOf(data);
  const scroller = zoom.querySelector('.zscroll');
  const older = zoom.querySelector('.zolder');
  let drawn = Math.min(BATCH, data.columns.length);
  drawLine(zoom);
  scroller.scrollLeft = scroller.scrollWidth; // newest on screen
  const update = () => {
    const end = scroller.scrollWidth - scroller.clientWidth;
    zoom.classList.toggle('left', scroller.scrollLeft > 2); // something hidden on the left: fade it
    older.hidden = !(scroller.scrollLeft > 2 && scroller.scrollLeft > end - 30); // until the first look left
    // Near the left end: the next older trainings, keeping the ones on screen in place.
    if (scroller.scrollLeft < scroller.clientWidth && drawn < data.columns.length) {
      const next = data.columns.slice(drawn, drawn + BATCH).reverse();
      drawn += next.length;
      const width = scroller.scrollWidth;
      zoom.querySelector('.zcol').insertAdjacentHTML('beforebegin', next.map(c => columnHtml(c, data, exercise, scale)).join(''));
      drawLine(zoom);
      scroller.scrollLeft += scroller.scrollWidth - width;
    }
  };
  scroller.addEventListener('scroll', update, { passive: true });
  update();
}

const observers = new Set(); // weekly charts redraw when their size changes

function mountWeekly(card) {
  const svg = card.querySelector('.plot');
  if (!svg) return;
  const id = Number(card.dataset.stats);
  const observer = new ResizeObserver(() => {
    if (svg.isConnected) drawLineChart(svg, card.querySelector('.ptip'), weeklySeries(id, range, metric));
  });
  observer.observe(svg);
  observers.add(observer);
}

function mountCard(card) {
  for (const observer of observers) observer.disconnect(); // only one card is on screen at a time
  observers.clear();
  mountTrainings(card);
  mountWeekly(card);
}

/** Draws the charts of the stats cards in `root` (after they are in the document). */
export function mountStats(root) {
  root.querySelectorAll('.exstats[data-stats]').forEach(mountCard);
}

// The buttons work the same in a page or a sheet: the card is drawn again in place.
document.addEventListener('click', ev => {
  const button = ev.target.closest?.('[data-stats-range], [data-stats-metric], [data-stats-older]');
  const card = button?.closest('.exstats[data-stats]');
  if (!card) return;
  if ('statsOlder' in button.dataset) {
    const scroller = card.querySelector('.zscroll');
    scroller.scrollBy({ left: -scroller.clientWidth * 0.8, behavior: 'smooth' });
    return;
  }
  if (button.dataset.statsRange) range = button.dataset.statsRange;
  if (button.dataset.statsMetric) metric = button.dataset.statsMetric;
  const fresh = document.createElement('div');
  fresh.innerHTML = statsCard(Number(card.dataset.stats));
  const next = fresh.firstElementChild;
  card.replaceWith(next);
  mountCard(next);
});
