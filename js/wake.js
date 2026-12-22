// Watch page only: a log of what happens when the watch screen wakes up, to find
// out why it is sometimes black when the wrist is raised. It only looks: it never
// scrolls, redraws or changes the page itself (watch.js can ask to hear of each
// waking with onWake).
//
// What the Apple Watch showed (Ant Browser): on raising the wrist there is no
// visibilitychange or pageshow; the only sign is that the page's timers run
// again after a pause ("gap"). The page then draws, all in place, yet the screen
// can stay black until the page scrolls.
//
// It records the page's events (visible/hidden, pageshow, focus, resize, …), long
// pauses of the page's timers (the watch stopped the page while the wrist was
// down), whether a frame is drawn after waking, and the first scroll, touch or
// Crown turn after waking. Each line has a snapshot of the page: scroll position,
// window and visible-area height, where the fixed screen (#ui) is and whether it
// has content. Kept on the watch (localStorage); nothing is sent anywhere.
const KEY = 'reps.watch.wake';
const MAX = 150;

let lines = (() => {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; }
})();
let saveTimer = null;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch { /* only a help */ } };

const pad = n => String(n).padStart(2, '0');
const time = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** The page as it is now, in one short string. */
function snapshot() {
  const ui = document.getElementById('ui');
  const r = ui?.getBoundingClientRect();
  const vv = window.visualViewport;
  const parts = [
    `y${Math.round(scrollY)}`,
    `h${innerHeight}`,
    vv ? `v${Math.round(vv.height)}@${Math.round(vv.offsetTop)}` : 'v-',
    r ? `ui${Math.round(r.top)}/${Math.round(r.height)}` : 'ui-',
    `n${ui?.querySelectorAll('*').length ?? 0}`,
    document.hidden ? 'hidden' : 'shown',
  ];
  if (!document.hasFocus()) parts.push('nofocus');
  return parts.join(' ');
}

/** Adds a line: what happened, and how the page looks now. */
export function note(what, withSnapshot = true) {
  lines.push(`${time(new Date())} ${what}${withSnapshot ? ` · ${snapshot()}` : ''}`);
  if (lines.length > MAX) lines = lines.slice(-MAX);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
}

/** Newest first. */
export const wakeLines = () => lines.slice().reverse();

// ------------------------------------------------------------------ waking
// After something that looks like waking, watch for one drawn frame and for the
// first scroll, touch or Crown turn (how long it took to get the screen back).
let wokeAt = 0, waitingInput = false;
const wakeHandlers = [];
/** Calls fn once each time the page seems to wake up. */
export const onWake = fn => wakeHandlers.push(fn);
function woke(why) {
  note(why);
  const now = Date.now();
  if (now - wokeAt < 1500) return; // the same waking (several events arrive at once)
  wokeAt = now;
  waitingInput = true;
  for (const fn of wakeHandlers) {
    try { fn(); } catch (error) { note(`on wake: ${error.message}`, false); }
  }
  let framed = false;
  requestAnimationFrame(() => { framed = true; note(`frame +${Date.now() - now}ms`); });
  setTimeout(() => { if (!framed) note('no frame within 3 s'); }, 3000);
  setTimeout(() => note('+1 s'), 1000);
}
function firstInput(kind) {
  if (!waitingInput) return;
  waitingInput = false;
  note(`first ${kind} +${((Date.now() - wokeAt) / 1000).toFixed(1)}s`);
}

// The page's timers stop while the watch is down; a long gap means it woke up.
let tick = Date.now();
setInterval(() => {
  const now = Date.now();
  if (now - tick > 3000) woke(`gap ${Math.round((now - tick) / 1000)}s`);
  tick = now;
}, 1000);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { note('hidden'); save(); } else woke('visible');
});
addEventListener('pageshow', e => woke(`pageshow${e.persisted ? ' (from cache)' : ''}`));
addEventListener('pagehide', () => { note('pagehide'); save(); });
addEventListener('focus', () => woke('focus'));
addEventListener('blur', () => note('blur'));
addEventListener('resize', () => note('resize'));
document.addEventListener('freeze', () => { note('freeze'); save(); });
document.addEventListener('resume', () => woke('resume'));
window.visualViewport?.addEventListener('resize', () => note('visible area resize'));
addEventListener('scroll', () => firstInput('scroll'), { passive: true });
addEventListener('wheel', () => firstInput('wheel'), { passive: true });
document.addEventListener('touchstart', () => firstInput('touch'), { passive: true });

// Taps: where, and what the page has there (to compare with what was on screen).
document.addEventListener('click', e => {
  const el = e.target.closest?.('[data-do]') ?? e.target;
  const what = el.dataset?.do ? `${el.dataset.do}${el.dataset.id ? ` ${el.dataset.id}` : ''}` : el.tagName?.toLowerCase();
  note(`tap ${Math.round(e.clientX)},${Math.round(e.clientY)} on ${what}`);
}, true);

note('page opened');
