import { fmtK, fmtSeconds } from '../format.js';

const PAD = { left: 40, right: 10, top: 26, bottom: 24 };

/** Round grid step for values up to `max`: 0.5, 1, 2 × a power of ten. */
export function niceStep(max) {
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const ratio = max / magnitude;
  return magnitude * (ratio > 5 ? 2 : ratio > 2 ? 1 : 0.5);
}

/** For seconds: whole steps of 5 s … 1 h, so the axis reads 5m, 10m, 15m. */
const SECOND_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
export const timeStep = max => SECOND_STEPS.find(s => max / s <= 5) ?? 3600 * Math.ceil(max / 18000);

/** Draws weekly rows ({ from, week, value }) into an SVG, with a hover tip. */
export function drawLineChart(svg, tip, { rows, unit }) {
  const width = svg.clientWidth;
  const height = svg.clientHeight;
  const points = rows.map((row, i) => ({ ...row, i })).filter(row => row.value !== null);
  const max = Math.max(1, ...points.map(p => p.value));
  const step = unit === 's' ? timeStep(max) : niceStep(max);
  const top = Math.ceil(max / step) * step;
  const x = i => PAD.left + ((width - PAD.left - PAD.right) * i) / (rows.length - 1);
  const y = value => PAD.top + (height - PAD.top - PAD.bottom) * (1 - value / top);

  let html = '';
  for (let v = 0; v <= top + 1e-9; v += step) {
    html += `<line x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`;
    html += `<text x="${PAD.left - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${unit === 's' ? fmtSeconds(Math.round(v)) : fmtK(v)}</text>`;
  }

  const every = Math.ceil(rows.length / (width < 520 ? 4 : 6));
  const dateFormat = rows.length > 16 ? { month: 'short' } : { month: 'short', day: 'numeric' };
  rows.forEach((row, i) => {
    if ((rows.length - 1 - i) % every) return;
    html += `<text x="${x(i)}" y="${height - 4}" text-anchor="middle" font-size="12" fill="var(--mute)">${row.from.toLocaleDateString(undefined, dateFormat)}</text>`;
  });

  const path = points.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.value)}`).join('');
  html += `<path d="${path}" fill="none" stroke="var(--c)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`;
  html += `<line class="cross" y1="${PAD.top}" y2="${height - PAD.bottom}" stroke="var(--mute)" stroke-dasharray="3 3" style="display:none"/>`;
  svg.innerHTML = html;

  const cross = svg.querySelector('.cross');
  svg.onpointermove = ev => {
    if (!points.length) return;
    const pointerX = ev.clientX - svg.getBoundingClientRect().left;
    const p = points.reduce((a, b) => (Math.abs(x(b.i) - pointerX) < Math.abs(x(a.i) - pointerX) ? b : a));
    cross.setAttribute('x1', x(p.i));
    cross.setAttribute('x2', x(p.i));
    cross.style.display = '';
    tip.style.display = 'block';
    tip.style.left = `${Math.min(width - 50, Math.max(50, x(p.i)))}px`;
    tip.textContent = `Week ${p.week} · ${unit === 's' ? fmtSeconds(p.value) : `${p.value.toLocaleString()} ${unit}`}`;
  };
  svg.onpointerleave = () => {
    tip.style.display = 'none';
    cross.style.display = 'none';
  };
}
