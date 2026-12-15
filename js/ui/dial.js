// Choosing a number by dragging. A drag that starts on a field with
// data-dial="<step>" and leaves it upwards or downwards opens a rolling dial
// over the field: numbers above are larger, numbers below smaller, one step
// per row. Letting go puts the number in the field, as if typed (input and
// change events), so the screen saves it the usual way. A tap still just
// focuses the field for typing.

const ROW = 34; // px per step
const SHOWN = 3; // rows shown above and below the current number
const SLOP = 6; // px the finger may move before a drag counts

let drag = null; // { el, step, base, y0, rect, active, dial, value }
let justDragged = false;

const decimals = step => (String(step).split('.')[1] ?? '').length;
const fmt = (n, step) => String(Number(n.toFixed(Math.max(decimals(step), 0))));

/**
 * The number to start from: what is typed, else the hint shown (the lower end
 * of a range), else the same field in the row above, else 0.
 */
function startValue(el) {
  const parse = text => {
    const n = parseFloat(String(text ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const above = el.closest('.set')?.previousElementSibling?.querySelector(`input[data-field="${el.dataset.field}"]`);
  return parse(el.value) ?? parse(el.dataset.fill) ?? parse(el.placeholder) ?? parse(above?.value) ?? 0;
}

function open(d) {
  const dial = document.createElement('div');
  dial.className = 'dial';
  dial.setAttribute('aria-hidden', 'true');
  const { left, width, top, height } = d.rect;
  Object.assign(dial.style, { left: `${left}px`, width: `${width}px`, top: `${top + height / 2 - ROW * (SHOWN + 0.5)}px`, height: `${ROW * (2 * SHOWN + 1)}px` });
  dial.innerHTML = '<div class="dial-list"></div><div class="dial-mark"></div>';
  document.body.append(dial);
  d.dial = dial;
  d.list = dial.firstChild;
}

/** Shows the dial at a fractional position: `pos` steps above the start. */
function draw(d, pos) {
  const centre = Math.round(pos);
  const rows = [];
  for (let k = centre + SHOWN + 1; k >= centre - SHOWN - 1; k--) {
    const value = d.base + k * d.step;
    const fade = Math.max(0.15, 1 - Math.abs(k - pos) / (SHOWN + 1));
    rows.push(`<div class="dial-row${k === centre ? ' on' : ''}" style="opacity:${fade.toFixed(2)}">${value < 0 ? '' : fmt(value, d.step)}</div>`);
  }
  d.list.innerHTML = rows.join('');
  // The list starts one row above the dial; move it so row `pos` sits in the middle.
  d.list.style.transform = `translateY(${(pos - centre - 1) * ROW}px)`;
}

function onDown(ev) {
  const el = ev.target.closest?.('input[data-dial]');
  if (!el || ev.button > 0) return;
  drag = { el, step: Number(el.dataset.dial) || 1, y0: ev.clientY, rect: el.getBoundingClientRect(), active: false };
}

function onMove(ev) {
  if (!drag) return;
  const d = drag;
  const dy = d.y0 - ev.clientY; // up is positive
  if (!d.active) {
    // Opens once the finger leaves the field above or below it.
    const outside = ev.clientY < d.rect.top - SLOP || ev.clientY > d.rect.bottom + SLOP;
    if (!outside) return;
    d.active = true;
    d.el.blur(); // no keyboard over the dial
    d.base = startValue(d.el);
    d.dy0 = dy; // the dial counts from where it opened, so it opens on the current number
    open(d);
  }
  ev.preventDefault();
  const minPos = -d.base / d.step; // no numbers below 0
  const pos = Math.max(minPos, (dy - d.dy0) / ROW);
  d.value = Math.max(0, d.base + Math.round(pos) * d.step);
  draw(d, pos);
}

function onUp(ev) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.active) return;
  ev.preventDefault();
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 400);
  d.dial.remove();
  const text = fmt(d.value, d.step);
  if (text === d.el.value) return;
  d.el.value = text;
  d.el.dispatchEvent(new Event('input', { bubbles: true }));
  d.el.dispatchEvent(new Event('change', { bubbles: true }));
}

function cancel() {
  drag?.dial?.remove();
  drag = null;
}

document.addEventListener('pointerdown', onDown);
document.addEventListener('pointermove', onMove, { passive: false });
document.addEventListener('pointerup', onUp);
document.addEventListener('pointercancel', cancel);
// After a drag, the touch that ends it must not focus the field (no keyboard).
const swallow = ev => {
  if (justDragged) ev.preventDefault();
};
document.addEventListener('touchend', swallow, { passive: false });
document.addEventListener('click', ev => {
  if (justDragged && ev.target.closest?.('input[data-dial]')) ev.preventDefault();
}, true);
