// Choosing a number by dragging. Touch a field with data-dial and hold it
// still for a moment: a dial opens over the field. Moving the finger rolls the
// numbers with it: smaller numbers sit above, larger below, so swipe up for more,
// down for less. Letting go puts the number in the field as if typed (input and change events), so the screen saves it the
// usual way. A quick tap still focuses the field, and a swipe that starts
// moving before the hold scrolls the page as usual.
//
// data-dial is the step ("1", "2.5"), "kg" (±1 and ±1.25 kg from where the
// drag starts, then multiples of 2.5 kg: get near first, fine-tune with a
// second drag; js/steps.js kgDial) or "time": seconds shown as m:ss, in
// steps of 15 s. Steps follow js/steps.js (shared with the watch). With
// data-zero-clears, rolling down to 0 empties the field (shown as "–").
import { fmtSeconds, parseDuration } from '../format.js';
import { kgDial, stepDown, stepUp } from '../steps.js';

export const options = {
  holdMs: 300, // how long to hold still before the dial opens
  largerBelow: true, // true: smaller numbers on top (swipe up = more), like iPhone pickers; false: larger on top
};
const ROW = 34; // px per step
const SHOWN = 3; // rows shown above and below the current number
const SLOP = 8; // px the finger may move during the hold before it counts as a scroll

/** Fields where 0 means empty (a set's reps, seconds and kg). */
const clears = el => 'zeroClears' in el.dataset;

let drag = null; // { el, kind, x0, y0, x, y, timer, active, dial, list, values, value }
let justDragged = false;

// Steps

const TIME_STEP = 15; // seconds

function kindOf(el) {
  if (el.dataset.dial === 'time') {
    return {
      parse: text => parseDuration(text),
      fmt: v => fmtSeconds(v),
      up: v => stepUp(v, TIME_STEP), // 1:23 → 1:30 → 1:45
      down: v => stepDown(v, TIME_STEP) ?? 0, // 1:23 → 1:15 → 1:00
    };
  }
  if (el.dataset.dial === 'kg') {
    const round = v => Math.round(v * 100) / 100;
    return {
      parse: text => {
        const n = parseFloat(String(text ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : null;
      },
      fmt: v => String(round(v)),
      up: v => v, down: v => v, // set from the start value when the dial opens (open)
      fromStart: start => kgDial(start),
    };
  }
  const step = Number(el.dataset.dial) || 1;
  const decimals = (String(step).split('.')[1] ?? '').length;
  const round = v => Number(v.toFixed(decimals));
  return {
    parse: text => {
      const n = parseFloat(String(text ?? '').replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    },
    fmt: v => String(round(v)),
    up: v => stepUp(v, step),
    down: v => stepDown(v, step) ?? 0,
  };
}

/**
 * The number to start from: what is typed, else the hint shown (the lower end
 * of a range), else the same field in the row above, else 0.
 */
function startValue(el, kind) {
  const above = el.closest('.set')?.previousElementSibling?.querySelector(`input[data-field="${el.dataset.field}"]`);
  const fill = el.dataset.fill ? Number(el.dataset.fill) : null;
  const hint = el.placeholder ? kind.parse(el.placeholder.split('–')[0]) : null;
  return kind.parse(el.value) ?? fill ?? hint ?? kind.parse(above?.value) ?? 0;
}

/** The value k steps above the start value (negative: below); stops at 0. */
function valueAt(d, k) {
  while (!d.values.has(k)) {
    const near = k > 0 ? d.hi : d.lo;
    const v = d.values.get(near);
    if (k > 0) d.values.set(++d.hi, d.kind.up(v));
    else d.values.set(--d.lo, d.kind.down(v));
  }
  return d.values.get(k);
}

// The dial

// While the dial is open, the phone's own long press on the field (keyboard,
// text selection) must not happen: the field is read-only and unselectable
// until shortly after the finger lifts.
function lock(el) {
  el.readOnly = true;
  el.classList.add('dialing');
  el.blur();
}
function unlock(el) {
  setTimeout(() => {
    el.readOnly = false;
    el.classList.remove('dialing');
    if (document.activeElement === el) el.blur();
    getSelection()?.removeAllRanges();
  }, 400);
}

/**
 * Where the field sits on the page, from the layout alone. Screen positions
 * (getBoundingClientRect, position: fixed) are off on the iPhone while the
 * keyboard is up, as the visible part of the page then moves on its own.
 */
function pagePosition(el) {
  let left = 0;
  let top = 0;
  let last = el;
  for (let e = el; e; e = e.offsetParent) {
    const inner = e !== el;
    left += e.offsetLeft + (inner ? e.clientLeft - e.scrollLeft : 0);
    top += e.offsetTop + (inner ? e.clientTop - e.scrollTop : 0);
    last = e;
  }
  // Inside something fixed (a sheet): that moves with the screen, not the page.
  if (getComputedStyle(last).position === 'fixed') {
    left += scrollX;
    top += scrollY;
  }
  return { left, top };
}

function open(d) {
  d.active = true;
  lock(d.el);
  d.values = new Map([[0, startValue(d.el, d.kind)]]);
  if (d.kind.fromStart) Object.assign(d.kind, d.kind.fromStart(d.values.get(0)));
  d.hi = d.lo = 0;
  const dial = document.createElement('div');
  dial.className = 'dial';
  dial.setAttribute('aria-hidden', 'true');
  const { left, top } = pagePosition(d.el);
  const width = d.el.offsetWidth;
  const height = d.el.offsetHeight;
  Object.assign(dial.style, { left: `${left}px`, width: `${width}px`, top: `${top + height / 2 - ROW * (SHOWN + 0.5)}px`, height: `${ROW * (2 * SHOWN + 1)}px` });
  dial.innerHTML = '<div class="dial-list"></div><div class="dial-mark"></div>';
  document.body.append(dial);
  d.dial = dial;
  d.list = dial.firstChild;
  d.y0 = d.y; // counts from where the finger is now
  draw(d, 0);
}

/** Shows the dial at a fractional position: `pos` steps above the start value. */
function draw(d, pos) {
  // Not below 0: the lowest position is the first step that reaches 0.
  let floor = 0;
  while (valueAt(d, floor) > 0) floor--;
  pos = Math.max(pos, floor);
  const centre = Math.round(pos);
  const sign = options.largerBelow ? -1 : 1; // where larger numbers sit: below (-1) or above (1)
  const rows = [];
  for (let r = SHOWN + 1; r >= -SHOWN - 1; r--) {
    const k = centre + r * sign; // the row r places above the middle shows step k
    const fade = Math.max(0.15, 1 - Math.abs(k - pos) / (SHOWN + 1));
    const v = valueAt(d, k);
    const text = k < floor ? '' : v === 0 && clears(d.el) ? '–' : d.kind.fmt(v);
    rows.push(`<div class="dial-row${k === centre ? ' on' : ''}" style="opacity:${fade.toFixed(2)}">${text}</div>`);
  }
  d.list.innerHTML = rows.join('');
  d.list.style.transform = `translateY(${(sign * (pos - centre) - 1) * ROW}px)`;
  d.value = valueAt(d, centre);
}

// Gestures: touch on the phone, the mouse elsewhere

function begin(target, x, y) {
  const el = target.closest?.('input[data-dial]');
  if (!el) return;
  cancel();
  const d = { el, kind: kindOf(el), x0: x, y0: y, x, y, active: false };
  d.timer = setTimeout(() => open(d), options.holdMs);
  drag = d;
}

function move(x, y, ev) {
  const d = drag;
  if (!d) return;
  d.x = x;
  d.y = y;
  if (!d.active) {
    if (Math.hypot(x - d.x0, y - d.y0) > SLOP) cancel(); // a scroll, not a hold
    return;
  }
  if (ev.cancelable) ev.preventDefault(); // the page does not scroll while the dial is open
  const up = (d.y0 - y) / ROW; // rows the finger moved up
  draw(d, options.largerBelow ? up : -up);
}

function end(ev) {
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.timer);
  if (!d.active) {
    if (d.focusOnTap && document.activeElement !== d.el) d.el.focus();
    return;
  }
  if (ev.cancelable) ev.preventDefault(); // no focus, no keyboard
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 400);
  d.dial.remove();
  unlock(d.el);
  const text = d.value === 0 && clears(d.el) ? '' : d.kind.fmt(d.value);
  if (text === d.el.value) return;
  d.el.value = text;
  d.el.dispatchEvent(new Event('input', { bubbles: true }));
  d.el.dispatchEvent(new Event('change', { bubbles: true }));
}

function cancel() {
  if (!drag) return;
  clearTimeout(drag.timer);
  drag.dial?.remove();
  if (drag.active) unlock(drag.el);
  drag = null;
}

let lastTouch = 0; // phones also send mouse events after a touch: ignore those
const at = ev => ev.changedTouches[0];
// While the keyboard is up, the phone takes a held finger in a text field for
// moving the caret and stops reporting its movement, so the dial never turns.
// Then the touch is kept from the phone, and a quick tap focuses the field here.
const keyboardUp = () => document.activeElement?.matches?.('input, textarea');
document.addEventListener('touchstart', ev => {
  lastTouch = Date.now();
  if (ev.touches.length !== 1) return cancel();
  begin(ev.target, at(ev).clientX, at(ev).clientY);
  if (drag && keyboardUp() && ev.cancelable) {
    ev.preventDefault();
    drag.focusOnTap = true;
  }
}, { passive: false });
document.addEventListener('touchmove', ev => move(at(ev).clientX, at(ev).clientY, ev), { passive: false });
document.addEventListener('touchend', ev => { lastTouch = Date.now(); end(ev); }, { passive: false });
document.addEventListener('touchcancel', cancel);
const isMouse = () => Date.now() - lastTouch > 800;
document.addEventListener('mousedown', ev => { if (ev.button === 0 && isMouse()) begin(ev.target, ev.clientX, ev.clientY); });
document.addEventListener('mousemove', ev => { if (isMouse()) move(ev.clientX, ev.clientY, ev); });
document.addEventListener('mouseup', ev => { if (isMouse()) end(ev); });
// Holding a field must not open the copy/paste menu.
document.addEventListener('contextmenu', ev => { if (ev.target.closest?.('input[data-dial]')) ev.preventDefault(); });
document.addEventListener('click', ev => {
  if (justDragged && ev.target.closest?.('input[data-dial]')) ev.preventDefault();
}, true);
