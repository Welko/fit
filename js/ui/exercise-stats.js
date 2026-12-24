// An exercise's progress, on its page (Exercises → an exercise) and when
// changing an exercise in a training or plan (ui/exercise-grid.js pickSwap).
//
// Three views: Trainings (zoomed in), 1 year and Max. On top of each, a bar
// with the year: in Trainings with the quarter (2026 Q4), one shade; in 1 year
// and Max a shade per year, labelled every 1, 2, 5 or 10 years as they fit.
//
// Trainings has a column per training, newest on the right, scrolled left for
// older ones (drawn BATCH at a time as they come near). Each column shows the
// training's sets as dots at the height of their weight (reps, or time, for
// exercises without weight); a set and the rows continuing it are one dot at
// its largest weight, and a number in a dot counts the sets at that weight.
// A line joins each training's heaviest dot; the axis fits the trainings on
// screen. Below, the sets as on the training's own page; tapping a column
// opens it.
//
// Between two trainings, a pill says how long the break was (3d, 2wk, 1mo,
// 1yr 2mo): tinted from a week. From a month the trainings move apart; from
// two months the line across is dashed with a break mark; from a year it stops,
// and the years show in the space. A last, empty column, Today, has the break
// since the last training before it. Dates in another year than this one show the year.
//
// 1 year and Max draw a line through the heaviest set of each training, or,
// when there are too many for POINT px each, of each week, month, quarter or
// year (the finest that fits). Behind it, the quarters (or, when those get too
// narrow, the years) take turns in shade. A tap on the line shows that training
// with its sets, or the period's heaviest training; from a period, "See all"
// shows its trainings in the Trainings view.
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { state, exerciseById, keyOf } from '../data/state.js';
import { filledRows, loggedSets, setNumbers } from '../data/trainings.js';
import { addDays, isoWeek, startOfWeek } from '../dates.js';
import { fmtDay, fmtK, fmtSeconds, fmtValue } from '../format.js';
import { colorVar } from './parts.js';

let range = 'trainings'; // 'trainings', 'year' (the last 365 days) or 'max'
let picked = null; // the point tapped in 1 year or Max: { exerciseId, range, key }
let target = null; // "See all": the training the Trainings view shows on the right (its key)

const DAY = 864e5;
const BATCH = 20; // columns drawn at a time
const PLOT = 210; // px: height of the dots' area
const PAD = 14; // px above the highest and below the lowest grid line
const BAR = 24; // px: the bar with the year
const TOP = BAR + 6; // px: where the plot starts, below the bar
const CHART = { left: 36, right: 6, height: 190, bottom: 20 }; // 1 year and Max, px
const POINT = 3; // px a point needs at least, or the trainings are grouped
const SIZES = ['training', 'week', 'month', 'quarter', 'year'];

/** Round grid step for a span of values: 0.5, 1 or 2 × a power of ten. */
function niceStep(span) {
  const magnitude = 10 ** Math.floor(Math.log10(span));
  const ratio = span / magnitude;
  return magnitude * (ratio > 5 ? 2 : ratio > 2 ? 1 : 0.5);
}

/** For seconds: whole steps of 5 s … 1 h, so the axis reads 5m, 10m, 15m. */
const SECOND_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
const timeStep = span => SECOND_STEPS.find(s => span / s <= 5) ?? 3600 * Math.ceil(span / 18000);

/** The card, to put in a page or sheet; mountStats draws its chart once it is in the document. */
export function statsCard(exerciseId) {
  const exercise = exerciseById(exerciseId);
  if (!exercise) return '';
  const button = (value, text) => `<button data-stats-range="${value}" class="${range === value ? 'on' : ''}">${text}</button>`;
  const ranges = `<div class="seg3">${button('trainings', 'Trainings')}${button('year', '1 year')}${button('max', 'Max')}</div>`;
  const data = columnsOf(exercise);
  return `<section class="card exstats" data-stats="${exercise.id}" style="${colorVar(exercise.categoryId)}">
    ${range === 'trainings' ? trainingsView(exercise, ranges, data) : chartView(exercise, ranges, data)}
  </section>`;
}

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

/** "Heaviest set of each training", "… per week". */
function subtitle({ weighted, timed }, size) {
  const each = size === 'training' ? 'each training' : `per ${size}`;
  if (weighted) return `Heaviest set ${size === 'training' ? 'of ' : ''}${each}`;
  if (timed) return `Longest set ${size === 'training' ? 'of ' : ''}${each}`;
  return `Most reps in a set, ${each}`;
}

/** The axis: round steps from below the lowest to above the highest value, over `height` px. */
function scaleOf(values, { weighted, timed }, height) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  let step = timed ? timeStep(Math.max(hi - lo, 15)) : niceStep(Math.max(hi - lo, hi * 0.2, 2));
  if (!weighted && !timed) step = Math.max(1, step); // whole reps
  lo = Math.max(0, Math.floor((lo - step / 2) / step) * step);
  hi = Math.ceil((hi + step / 2) / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(Number(v.toFixed(3)));
  return {
    lo, hi, ticks,
    y: v => PAD + (height - 2 * PAD) * (1 - (v - lo) / (hi - lo)),
    label: v => (timed ? fmtSeconds(Math.round(v)) : v >= 1000 ? fmtK(v) : String(v)),
  };
}

const hrefOf = t => (t.end === null ? '#/training' : `#/trainings/${keyOf(t)}`);

/** A training's sets as on its page; `mark`: the heaviest (first) one highlighted. */
function rowsHtml(column, data, exercise, mark = false) {
  let marked = !mark;
  return column.rows.map(({ set, number }) => {
    if (set.isBreak) return `<div><span></span><span class="rest">${fmtSeconds(set.value)} rest</span></div>`;
    const value = fmtValue(set.value, exercise.measure);
    const text = set.weight !== null ? `${value}<i>×</i>${set.weight}<i>kg</i>` : exercise.measure === 'time' ? value : `${value}<i> reps</i>`;
    const hi = !marked && (data.weighted ? set.weight ?? 0 : set.value) === column.top;
    if (hi) marked = true;
    return `<div><span class="k">${number ?? ''}</span><b${hi ? ' class="hi"' : ''}>${text}</b></div>`;
  }).join('');
}

// The Trainings view

const quarterOf = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
};

// Breaks between trainings

const dayOf = ms => new Date(ms).setHours(0, 0, 0, 0);
const daysBetween = (a, b) => Math.round((dayOf(b) - dayOf(a)) / DAY);
/** Whole calendar months from a to b (31 Jan → 28 Feb is 0). */
function monthsBetween(a, b) {
  const from = new Date(a);
  const to = new Date(b);
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  return to.getDate() < from.getDate() ? months - 1 : months;
}

/** A break from a to b: its pill text and its step ('', 'wk', 'mo', 'mo2' or 'yr'). */
export function breakOf(a, b) {
  const days = daysBetween(a, b);
  const months = monthsBetween(a, b);
  if (months >= 12) return { step: 'yr', text: `${Math.floor(months / 12)}yr${months % 12 ? ` ${months % 12}mo` : ''}` };
  if (months >= 1) return { step: months >= 2 ? 'mo2' : 'mo', text: `${months}mo` };
  if (days >= 14) return { step: 'wk', text: `${Math.round(days / 7)}wk` };
  return { step: days >= 7 ? 'wk' : '', text: days ? `${days}d` : 'same day' };
}

/** What goes between an older training (at `a`) and the next one (at `b`): a pill, or a space with the pill. */
function breakHtml(a, b) {
  const { step, text } = breakOf(a, b);
  const pill = `<span class="zgap ${step}">${text}</span>`;
  if (step !== 'mo' && step !== 'mo2' && step !== 'yr') return `<span class="zat">${pill}</span>`;
  const years = step === 'yr' ? `<span class="zyears">${new Date(a).getFullYear()} – ${new Date(b).getFullYear()}</span>` : '';
  return `<span class="zspace ${step}">${years}${pill}</span>`;
}

function todayHtml(last) {
  if (dayOf(last.start) === dayOf(Date.now())) return '';
  return `<span class="zitem">${breakHtml(last.start, Date.now())}<span class="zcol ztoday">
    <span class="zplot"></span><span class="zdate">Today</span>
  </span></span>`;
}

/** Columns ({ q, html }, oldest first) in runs of one quarter, each with its bar. */
function runsHtml(items) {
  let html = '';
  items.forEach((item, i) => {
    if (item.q !== items[i - 1]?.q) html += `${i ? '</span>' : ''}<span class="zrun" data-q="${item.q}"><i class="zq"><b>${item.q}</b></i>`;
    html += item.html;
  });
  return items.length ? `${html}</span>` : '';
}

/** Columns `from` (newest) up to `to` of data.columns, oldest first, for runsHtml. */
function itemsOf(data, exercise, scale, from, to) {
  const items = [];
  for (let i = Math.min(to, data.columns.length) - 1; i >= from; i--) {
    items.push({ q: quarterOf(data.columns[i].training.start), html: columnHtml(data, i, exercise, scale) });
  }
  return items;
}

function trainingsView(exercise, ranges, data) {
  const head = `<div class="name">Progress</div><div class="mute small">${subtitle(data, 'training')}</div>${ranges}`;
  if (!data.columns.length) return `${head}<p class="mute">No sets logged yet.</p>`;
  // From "See all": enough columns to show that training, and some before it.
  const at = target ? data.columns.findIndex(c => String(keyOf(c.training)) === target) : -1;
  const count = Math.max(BATCH, at + 1 + BATCH);
  const scale = scaleOf(data.columns.slice(0, count).flatMap(c => [...c.dots.keys()]), data, PLOT); // until mount fits it
  const items = itemsOf(data, exercise, scale, 0, count);
  const today = todayHtml(data.columns[0].training);
  if (today) items.push({ q: quarterOf(Date.now()), html: today });
  return `${head}
    <div class="zoom">
      <div class="zaxis"></div>
      <div class="zscroll"><div class="zrow">
        <svg class="zline" height="${PLOT}"></svg>
        ${runsHtml(items)}
      </div></div>
      <div class="zfade"></div>
      <button class="zolder" data-stats-older hidden>${icon('back', 16)}Older</button>
    </div>`;
}

function columnHtml(data, index, exercise, scale) {
  const column = data.columns[index];
  const dots = [...column.dots].map(([v, n]) => `<i class="zdot${n > 1 ? ' n' : ''}" data-v="${v}" style="top:${scale.y(v)}px">${n > 1 ? n : ''}</i>`).join('');
  const t = column.training;
  const older = data.columns[index + 1]?.training; // the one before it (its break)
  const year = new Date(t.start).getFullYear();
  const date = fmtDay(t.start) + (year === new Date().getFullYear() ? '' : ` <span class="y">${year}</span>`);
  return `<span class="zitem">${older ? breakHtml(older.start, t.start) : ''}<a class="zcol" href="${hrefOf(t)}" data-k="${keyOf(t)}" data-top="${column.top}" data-break="${older ? breakOf(older.start, t.start).step : ''}">
    <div class="zplot">${dots}</div>
    <span class="zdate">${date}</span>
    <div class="zl">${rowsHtml(column, data, exercise)}</div>
  </a></span>`;
}

/**
 * The line through each column's heaviest dot: dashed with a break mark across
 * two months or more, none across a year. `layout`: the drawn columns, oldest first.
 */
function drawLine(row, layout, scale) {
  const svg = row.querySelector('.zline');
  const points = layout.map(c => [(c.left + c.right) / 2, scale.y(c.top)].map(n => Number(n.toFixed(1))));
  let solid = '';
  let dashed = '';
  let marks = '';
  layout.forEach((column, k) => {
    if (!k || column.gap === 'yr') return;
    const segment = `M${points[k - 1]}L${points[k]}`;
    if (column.gap !== 'mo2') {
      solid += segment;
      return;
    }
    dashed += segment;
    const [x, y] = [(points[k - 1][0] + points[k][0]) / 2, (points[k - 1][1] + points[k][1]) / 2];
    marks += `M${x - 7},${y + 9}L${x - 1},${y - 9}M${x + 1},${y + 9}L${x + 7},${y - 9}`;
  });
  svg.setAttribute('width', row.scrollWidth);
  svg.innerHTML = `<path d="${solid}"/><path class="dash" d="${dashed}"/><path class="gapmark" d="${marks}"/><path class="mark" d="${marks}"/>`;
}

function mountTrainings(card) {
  const zoom = card.querySelector('.zoom');
  if (!zoom) return;
  const exercise = exerciseById(Number(card.dataset.stats));
  const data = columnsOf(exercise);
  const scroller = zoom.querySelector('.zscroll');
  const row = zoom.querySelector('.zrow');
  const older = zoom.querySelector('.zolder');
  let drawn = row.querySelectorAll('a.zcol').length;
  let layout = [];
  let scale = null;
  const measure = () => {
    const base = row.getBoundingClientRect().left;
    layout = [...row.querySelectorAll('a.zcol')].map(el => {
      const r = el.getBoundingClientRect();
      const values = [...el.querySelectorAll('.zdot')].map(dot => Number(dot.dataset.v));
      return { el, left: r.left - base, right: r.right - base, top: Number(el.dataset.top), gap: el.dataset.break, values };
    });
  };
  // The axis, from the trainings on screen.
  const fit = () => {
    const from = scroller.scrollLeft;
    const to = from + scroller.clientWidth;
    const seen = layout.filter(c => c.right > from && c.left < to);
    if (!seen.length) return;
    const next = scaleOf(seen.flatMap(c => c.values), data, PLOT);
    if (scale && next.lo === scale.lo && next.hi === scale.hi && next.ticks.length === scale.ticks.length) return;
    scale = next;
    row.querySelectorAll('.zgrid').forEach(line => line.remove());
    row.insertAdjacentHTML('afterbegin', scale.ticks.map(v => `<i class="zgrid" style="top:${TOP + scale.y(v)}px"></i>`).join(''));
    zoom.querySelector('.zaxis').innerHTML = scale.ticks.map(v => `<span style="top:${TOP + scale.y(v)}px">${scale.label(v)}</span>`).join('');
    for (const dot of row.querySelectorAll('.zdot')) dot.style.top = `${scale.y(Number(dot.dataset.v))}px`;
    drawLine(row, layout, scale);
  };
  measure();
  const shown = target && layout.find(c => c.el.dataset.k === target);
  target = null;
  scroller.scrollLeft = shown ? shown.right - scroller.clientWidth : scroller.scrollWidth; // newest on screen
  const update = () => {
    const end = scroller.scrollWidth - scroller.clientWidth;
    zoom.classList.toggle('left', scroller.scrollLeft > 2); // something hidden on the left: fade it
    older.hidden = !(scroller.scrollLeft > 2 && scroller.scrollLeft > end - 30); // until the first look left
    // Near the left end: the next older trainings, keeping the ones on screen in place.
    if (scroller.scrollLeft < scroller.clientWidth && drawn < data.columns.length) {
      const items = itemsOf(data, exercise, scale ?? scaleOf([0], data, PLOT), drawn, drawn + BATCH);
      drawn += items.length;
      const width = scroller.scrollWidth;
      const first = row.querySelector('.zrun');
      first.insertAdjacentHTML('beforebegin', runsHtml(items));
      const run = first.previousElementSibling; // the same quarter goes on in one run
      if (run.dataset.q === first.dataset.q) {
        first.querySelector('.zq').after(...run.querySelectorAll(':scope > .zitem'));
        run.remove();
      }
      scroller.scrollLeft += scroller.scrollWidth - width;
      measure();
      scale = null; // drawn again
    }
    fit();
  };
  scroller.addEventListener('scroll', update, { passive: true });
  update();
}

// 1 year and Max

/** The week, month, quarter or year a training at `ms` is in (or just the training): its key and span. */
function periodOf(size, ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const span = (a, b) => ({ key: a.getTime(), from: a.getTime(), to: b.getTime() });
  if (size === 'training') return { key: ms, from: ms, to: ms };
  if (size === 'week') {
    const monday = startOfWeek(d);
    return span(monday, addDays(monday, 7));
  }
  if (size === 'month') return span(new Date(y, d.getMonth(), 1), new Date(y, d.getMonth() + 1, 1));
  if (size === 'quarter') {
    const q = Math.floor(d.getMonth() / 3) * 3;
    return span(new Date(y, q, 1), new Date(y, q + 3, 1));
  }
  return span(new Date(y, 0, 1), new Date(y + 1, 0, 1));
}

/** Columns (oldest first) by period, each with its heaviest training (the later one of equals). */
function groupsOf(columns, size) {
  const groups = [];
  for (const column of columns) {
    const period = periodOf(size, column.training.start);
    if (groups.at(-1)?.key !== period.key) groups.push({ ...period, columns: [] });
    groups.at(-1).columns.push(column);
  }
  for (const g of groups) g.best = g.columns.reduce((a, b) => (b.top >= a.top ? b : a));
  return groups;
}

/** "Week 31, 2026", "July 2026", "2026 Q3", "2026". */
function titleOf(group, size) {
  const d = new Date(group.from);
  if (size === 'week') return `Week ${isoWeek(d)}, ${addDays(d, 3).getFullYear()}`;
  if (size === 'month') return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  if (size === 'quarter') return `${d.getFullYear()} Q${d.getMonth() / 3 + 1}`;
  return String(d.getFullYear());
}

const longDate = (ms, year) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(year && { year: 'numeric' }) });
const valueText = ({ timed }, v) => (timed ? fmtSeconds(v) : v.toLocaleString());
const unitOf = ({ weighted, timed }) => (weighted ? 'kg ' : timed ? '' : 'reps ');

/** The trainings in range, newest first. */
const inRange = data => (range === 'year' ? data.columns.filter(c => c.training.start >= Date.now() - 365 * DAY) : data.columns);

function chartView(exercise, ranges, data) {
  const head = `<div class="name">Progress</div><div class="mute small exsub">${subtitle(data, 'training')}</div>${ranges}`;
  const shown = inRange(data);
  if (!shown.length) return `${head}<p class="mute">${data.columns.length ? 'No sets logged in this range.' : 'No sets logged yet.'}</p>`;
  const last = shown[0];
  const day = new Date(last.training.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${head}
    <div class="hero"><span class="num">${valueText(data, last.top)}</span><span class="mute small">${unitOf(data)}on ${day}</span></div>
    <svg class="ychart" role="img" aria-label="${subtitle(data, 'training')}: ${esc(exercise.name)}"></svg>
    <div class="ydetail"></div>`;
}

/** The tapped point: its training (or the period's heaviest) with its sets. */
function detailHtml(group, size, data, exercise) {
  const best = group.best;
  const t = best.training;
  const open = `<a href="${hrefOf(t)}">Open ›</a>`;
  const sets = `<div class="zl">${rowsHtml(best, data, exercise, true)}</div>`;
  if (size === 'training') return `<div class="yd"><div class="h"><b>${longDate(t.start, true)}</b>${open}</div>${sets}</div>`;
  const title = titleOf(group, size);
  const n = group.columns.length;
  const most = data.weighted ? 'the heaviest' : 'the best';
  return `<div class="yd"><div class="h"><b>${title}</b></div>
    <div class="sub">${n === 1 ? '1 training:' : `${n} trainings · ${most}:`}</div>
    <div class="h day"><b>${longDate(t.start, !title.includes(String(new Date(t.start).getFullYear())))}</b>${open}</div>${sets}
    ${n > 1 ? `<button class="all" data-stats-see="${keyOf(group.columns.at(-1).training)}">See all ${n} in Trainings</button>` : ''}</div>`;
}

let clips = 0; // ids for the charts' clip paths

function drawChart(card) {
  const svg = card.querySelector('.ychart');
  const width = svg?.isConnected ? svg.clientWidth : 0;
  if (!width) return;
  const exercise = exerciseById(Number(card.dataset.stats));
  const data = columnsOf(exercise);
  const shown = inRange(data).slice().reverse(); // oldest first
  const { left: L, right: R, height: H, bottom: B } = CHART;
  const now = Date.now();
  let from = now - 365 * DAY;
  if (range === 'max') {
    from = Math.min(shown[0].training.start, now - 28 * DAY);
    from -= (now - from) * 0.02;
  }
  const x = ms => L + ((width - L - R) * (ms - from)) / (now - from);

  const room = Math.floor((width - L - R) / POINT);
  const size = SIZES.find(s => new Set(shown.map(c => periodOf(s, c.training.start).key)).size <= room) ?? 'year';
  const groups = groupsOf(shown, size);
  for (const g of groups) g.x = size === 'training' ? x(g.from) : x((Math.max(g.from, from) + Math.min(g.to, now)) / 2);
  const scale = scaleOf(groups.map(g => g.best.top), data, H);
  const y = v => TOP + scale.y(v);
  card.querySelector('.exsub').textContent = subtitle(data, size);

  // The years on top, the quarters (or years) behind
  const shade = pct => `color-mix(in oklab, var(--ink) ${pct}%, var(--card))`;
  const rect = (a, b, top, height, fill) => `<rect x="${x(a)}" y="${top}" width="${x(b) - x(a)}" height="${height}" fill="${fill}"/>`;
  const yearWidth = ((width - L - R) * 365.25 * DAY) / (now - from);
  const every = [1, 2, 5, 10, 20, 50].find(k => yearWidth * k >= 36) ?? 100;
  const LABEL = 34; // px: a year's name
  let bar = '';
  let bands = '';
  let labels = '';
  let labelEnd = -Infinity;
  for (let year = new Date(from).getFullYear(); year <= new Date(now).getFullYear(); year++) {
    const a = Math.max(from, new Date(year, 0, 1).getTime());
    const b = Math.min(now, new Date(year + 1, 0, 1).getTime());
    bar += rect(a, b, 0, BAR, shade(year % 2 ? 6 : 13));
    if (yearWidth / 4 < 6) bands += rect(a, b, TOP, H, shade(year % 2 ? 2 : 4.8));
    else for (let q = 0; q < 12; q += 3) {
      const start = new Date(year, q, 1).getTime();
      const qa = Math.max(from, start);
      const qb = Math.min(now, new Date(year, q + 3, 1).getTime());
      if (qb <= qa) continue;
      bands += rect(qa, qb, TOP, H, shade(q % 6 ? 4.8 : 2));
      if (start >= from && x(qb) - x(qa) > 26) {
        labels += `<text x="${x(qa) + 4}" y="${TOP + H + 14}" font-size="11" fill="var(--mute)">${new Date(start).toLocaleDateString(undefined, { month: 'short' })}</text>`;
      }
    }
    let at = null;
    if (every === 1) at = x(b) - x(a) >= LABEL ? (x(a) + x(b)) / 2 : null;
    else if (year % every === 0 && new Date(year, 6, 1).getTime() >= from) at = x(Math.min(now, new Date(year, 6, 1).getTime()));
    if (at === null) continue;
    at = Math.min(Math.max(at, L + LABEL / 2 + 2), width - R - LABEL / 2 - 2); // inside the bar
    if (at - LABEL / 2 < labelEnd + 4) continue;
    labelEnd = at + LABEL / 2;
    labels += `<text x="${at}" y="16.5" text-anchor="middle" font-size="13" font-weight="700" fill="var(--ink)">${year}</text>`;
  }
  const clip = `xc${++clips}`;
  let base = `<defs><clipPath id="${clip}"><rect x="${L}" y="0" width="${width - L - R}" height="${BAR}" rx="7"/><rect x="${L}" y="${TOP}" width="${width - L - R}" height="${H}"/></clipPath></defs>
    <g clip-path="url(#${clip})">${bands}${bar}</g>${labels}`;
  for (const v of scale.ticks) {
    base += `<line x1="${L}" x2="${width - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`;
    base += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${scale.label(v)}</text>`;
  }

  // The line: dashed across a break of two months or more
  const points = groups.map(g => `${g.x.toFixed(1)},${y(g.best.top).toFixed(1)}`);
  const gaps = groups.map((g, k) => k > 0 && ['mo2', 'yr'].includes(breakOf(groups[k - 1].columns.at(-1).training.start, g.columns[0].training.start).step));
  let solid = '';
  let dashed = '';
  let dots = '';
  points.forEach((p, k) => {
    if (gaps[k]) dashed += `M${points[k - 1]}L${p}`;
    solid += `${!k || gaps[k] ? 'M' : 'L'}${p}`;
    if ((!k || gaps[k]) && (k === points.length - 1 || gaps[k + 1])) dots += `<circle cx="${groups[k].x}" cy="${y(groups[k].best.top)}" r="3.5" class="yone"/>`; // a point on its own
  });
  base += `<path class="yline" d="${solid}"/><path class="yline dash" d="${dashed}"/>${dots}`;

  const detail = card.querySelector('.ydetail');
  const paint = group => {
    let marker = '';
    if (group) marker = `<line x1="${group.x}" x2="${group.x}" y1="${TOP}" y2="${TOP + H}" class="ymark"/><circle cx="${group.x}" cy="${y(group.best.top)}" r="5.5" class="ydot"/>`;
    svg.innerHTML = base + marker;
    detail.innerHTML = group ? detailHtml(group, size, data, exercise) : '';
  };
  svg.setAttribute('height', TOP + H + B);
  const mine = picked?.exerciseId === exercise.id && picked.range === range;
  paint(mine ? groups.find(g => g.key === picked.key) : null);

  // A tap (or a finger moving along) picks the nearest point.
  let pressed = false;
  const pick = ev => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    const group = groups.reduce((a, b) => (Math.abs(b.x - px) < Math.abs(a.x - px) ? b : a));
    if (picked?.key === group.key && picked.range === range && picked.exerciseId === exercise.id && detail.firstChild) return;
    picked = { exerciseId: exercise.id, range, key: group.key };
    paint(group);
  };
  svg.onpointerdown = ev => {
    pressed = true;
    pick(ev);
  };
  svg.onpointermove = ev => pressed && pick(ev);
  svg.onpointerup = svg.onpointercancel = svg.onpointerleave = () => {
    pressed = false;
  };
}

const observers = new Set(); // charts redraw when their size changes

function mountChart(card) {
  const svg = card.querySelector('.ychart');
  if (!svg) return;
  const observer = new ResizeObserver(() => drawChart(card));
  observer.observe(svg);
  observers.add(observer);
  drawChart(card);
}

function mountCard(card) {
  for (const observer of observers) observer.disconnect(); // only one card is on screen at a time
  observers.clear();
  mountTrainings(card);
  mountChart(card);
}

/** Draws the charts of the stats cards in `root` (after they are in the document). */
export function mountStats(root) {
  root.querySelectorAll('.exstats[data-stats]').forEach(mountCard);
}

// The buttons work the same in a page or a sheet: the card is drawn again in place.
document.addEventListener('click', ev => {
  const button = ev.target.closest?.('[data-stats-range], [data-stats-older], [data-stats-see]');
  const card = button?.closest('.exstats[data-stats]');
  if (!card) return;
  if ('statsOlder' in button.dataset) {
    const scroller = card.querySelector('.zscroll');
    scroller.scrollBy({ left: -scroller.clientWidth * 0.8, behavior: 'smooth' });
    return;
  }
  if (button.dataset.statsRange) range = button.dataset.statsRange;
  if (button.dataset.statsSee) {
    target = button.dataset.statsSee;
    range = 'trainings';
  }
  picked = null;
  const fresh = document.createElement('div');
  fresh.innerHTML = statsCard(Number(card.dataset.stats));
  const next = fresh.firstElementChild;
  card.replaceWith(next);
  mountCard(next);
});
