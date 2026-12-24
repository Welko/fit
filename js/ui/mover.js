// Moving a row up or down by holding its handle. Hold an element with
// data-move still for a moment (as long as the number dial, js/ui/dial.js): a
// small window opens around it with ▲ above and ▼ below (both below when there
// is no room above on the screen, both above when there is none below). Drag
// onto an arrow and let go: the element gets a "move" event with
// detail.by = -1 (up) or 1 (down). Letting go anywhere else does nothing, and a
// quick tap is still a tap. data-move="up", "down" or "both" says which way
// the row can go; the element gets a "movestart" event first, to set it.
import { options as dialOptions } from './dial.js';

const SLOP = 8; // px the finger may move during the hold before it counts as a scroll
const CELL = 40; // px per cell of the window
const WIDTH = 46;

let hold = null; // { el, x0, y0, timer, active, box, arrows: [{ by, node }], on }
let justMoved = false;

const tri = up => `<svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><path d="${up ? 'M9 1 17 11H1Z' : 'M9 11 17 1H1Z'}" fill="currentColor"/></svg>`;

/** Where the element sits on the page, from the layout alone (as in dial.js: right with the keyboard up too). */
function pagePosition(el) {
  let left = 0;
  let top = 0;
  for (let e = el; e; e = e.offsetParent) {
    const inner = e !== el;
    left += e.offsetLeft + (inner ? e.clientLeft - e.scrollLeft : 0);
    top += e.offsetTop + (inner ? e.clientTop - e.scrollTop : 0);
  }
  return { left, top };
}

function open(h) {
  h.active = true;
  h.el.dispatchEvent(new CustomEvent('movestart', { bubbles: true })); // a chance to bring data-move up to date
  const ways = h.el.dataset.move;
  if (!ways) return cancel();
  const up = ways === 'up' || ways === 'both';
  const down = ways === 'down' || ways === 'both';
  const { left, top } = pagePosition(h.el);
  const middle = top + h.el.offsetHeight / 2;
  // The part of the page on screen (above the keyboard, if it is up).
  const vv = window.visualViewport;
  const seenTop = vv ? vv.pageTop : scrollY;
  const seenBottom = seenTop + (vv ? vv.height : innerHeight);
  const roomAbove = middle - CELL / 2 - seenTop >= CELL + 8;
  const roomBelow = seenBottom - (middle + CELL / 2) >= CELL + 8;
  // Cells from the top: arrows around the number where there is room.
  let cells = [up && 'up', 'num', down && 'down'].filter(Boolean);
  if (up && down && !roomAbove) cells = ['num', 'up', 'down'];
  else if (up && down && !roomBelow) cells = ['up', 'down', 'num'];
  const box = document.createElement('div');
  box.className = 'mover';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = cells.map(c => (c === 'num'
    ? `<div class="mover-n">${h.el.innerHTML}</div>`
    : `<div class="mover-a" data-by="${c === 'up' ? -1 : 1}">${tri(c === 'up')}</div>`)).join('');
  const at = cells.indexOf('num');
  Object.assign(box.style, { left: `${left + h.el.offsetWidth / 2 - WIDTH / 2}px`, top: `${middle - CELL / 2 - at * CELL}px` });
  document.body.append(box);
  h.box = box;
  h.arrows = [...box.querySelectorAll('.mover-a')].map(node => ({ by: Number(node.dataset.by), node }));
  h.on = null;
  h.el.classList.add('moving');
}

/** The arrow at the finger's height, if any (left and right do not matter). */
function arrowAt(h, y) {
  return h.arrows.find(a => {
    const r = a.node.getBoundingClientRect();
    return y >= r.top && y < r.bottom;
  }) ?? null;
}

function begin(target, x, y) {
  const el = target.closest?.('[data-move]');
  if (!el) return;
  cancel();
  const h = { el, x0: x, y0: y, active: false };
  h.timer = setTimeout(() => open(h), dialOptions.holdMs);
  hold = h;
}

function move(x, y, ev) {
  const h = hold;
  if (!h) return;
  if (!h.active) {
    if (Math.hypot(x - h.x0, y - h.y0) > SLOP) cancel(); // a scroll, not a hold
    return;
  }
  if (ev.cancelable) ev.preventDefault(); // the page stays put while the window is open
  const on = arrowAt(h, y);
  if (on === h.on) return;
  h.on?.node.classList.remove('on');
  on?.node.classList.add('on');
  h.on = on;
}

function end(ev) {
  const h = hold;
  if (!h) return;
  hold = null;
  clearTimeout(h.timer);
  if (!h.active) return;
  if (ev.cancelable) ev.preventDefault();
  justMoved = true;
  setTimeout(() => { justMoved = false; }, 400);
  close(h);
  if (h.on) h.el.dispatchEvent(new CustomEvent('move', { bubbles: true, detail: { by: h.on.by } }));
}

function close(h) {
  h.box?.remove();
  h.el.classList.remove('moving');
}

function cancel() {
  if (!hold) return;
  clearTimeout(hold.timer);
  close(hold);
  hold = null;
}

let lastTouch = 0; // phones also send mouse events after a touch: ignore those
const at = ev => ev.changedTouches[0];
document.addEventListener('touchstart', ev => {
  lastTouch = Date.now();
  if (ev.touches.length !== 1) return cancel();
  begin(ev.target, at(ev).clientX, at(ev).clientY);
}, { passive: true });
document.addEventListener('touchmove', ev => move(at(ev).clientX, at(ev).clientY, ev), { passive: false });
document.addEventListener('touchend', ev => { lastTouch = Date.now(); end(ev); }, { passive: false });
document.addEventListener('touchcancel', cancel);
const isMouse = () => Date.now() - lastTouch > 800;
document.addEventListener('mousedown', ev => { if (ev.button === 0 && isMouse()) begin(ev.target, ev.clientX, ev.clientY); });
document.addEventListener('mousemove', ev => { if (isMouse()) move(ev.clientX, ev.clientY, ev); });
document.addEventListener('mouseup', ev => { if (isMouse()) end(ev); });
document.addEventListener('contextmenu', ev => { if (ev.target.closest?.('[data-move]')) ev.preventDefault(); });
// The hold is not a tap as well.
window.addEventListener('click', ev => {
  if (justMoved && ev.target.closest?.('[data-move]')) {
    ev.preventDefault();
    ev.stopPropagation();
  }
}, true);
