import { $, esc } from '../dom.js';
import { exerciseById } from '../data/state.js';
import { weeklySeries } from '../stats.js';
import { fmtSeconds } from '../format.js';
import { colorVar, topBar } from '../ui/parts.js';
import { exerciseGrid } from '../ui/exercise-grid.js';
import { drawLineChart } from '../ui/line-chart.js';
import { backTo, refresh } from '../router.js';

let range = 'year'; // 'year' (52 weeks) or 'max'
let metric = 'max'; // 'max' or 'volume'
let resizeObserver = null;

export function render(param) {
  const exercise = exerciseById(Number(param));
  const head = topBar('Progress', backTo('#/'));
  const picker = exerciseGrid({ href: e => `#/progress/${e.id}`, selected: exercise?.id });
  if (!exercise) return `${head}<div class="card empty">Pick an exercise to see its weekly progress.</div>${picker}`;

  const { rows, unit, label } = weeklySeries(exercise.id, range, metric);
  const last = rows.findLast(row => row.value !== null);
  const rangeButton = (value, text) => `<button data-act="range" data-range="${value}" class="${range === value ? 'on' : ''}">${text}</button>`;
  const metricButton = (value, text) => `<button data-act="metric" data-metric="${value}" class="${metric === value ? 'on' : ''}">${text}</button>`;
  const hero = last
    ? `<div class="hero"><span class="num">${unit === 's' ? fmtSeconds(last.value) : last.value.toLocaleString()}</span><span class="mute small">${unit === 's' ? '' : unit} in week ${last.week}</span></div>`
    : '<p class="mute">No sets logged in this range.</p>';

  return `${head}
    <section class="card">
      <div class="prog-head">
        <div><div class="name">${esc(exercise.name)}</div><div class="mute small">${label}</div></div>
        <div class="seg2">${rangeButton('year', '1 year')}${rangeButton('max', 'Max')}</div>
      </div>
      <div class="seg2 metric">${metricButton('max', 'Max')}${metricButton('volume', 'Volume')}</div>
      ${hero}
      <div class="fig" style="${colorVar(exercise.categoryId)}">
        <svg id="plot" role="img" aria-label="Weekly ${label} for ${esc(exercise.name)}"></svg>
        <div class="ptip" id="ptip"></div>
      </div>
    </section>
    ${picker}`;
}

export function mount(root, param) {
  resizeObserver?.disconnect();
  const svg = $('#plot', root);
  if (!svg) return;
  const draw = () => drawLineChart(svg, $('#ptip', root), weeklySeries(Number(param), range, metric));
  resizeObserver = new ResizeObserver(draw);
  resizeObserver.observe(svg);
}

export const actions = {
  range(el) {
    range = el.dataset.range;
    refresh();
  },
  metric(el) {
    metric = el.dataset.metric;
    refresh();
  },
};
