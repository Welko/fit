// Screens are picked from the URL hash: #/history/2026-11, #/exercises/12, …
// Each view module exports render(param) and optionally enter, leave, mount,
// actions (keyed by data-act), input, change and submit.
import { state, currentTraining } from './data/state.js';
import { navBar, tickTimers } from './ui/parts.js';
import { fitAll } from './ui/grow.js';
import { confirmDialog } from './ui/dialog.js';
import * as login from './views/login.js';
import * as history from './views/history.js';
import * as detail from './views/detail.js';
import * as exercises from './views/exercises.js';
import * as exercise from './views/exercise.js';
import * as exerciseEdit from './views/exercise-edit.js';
import * as training from './views/training.js';
import * as plans from './views/plans.js';
import * as planEdit from './views/plan-edit.js';
import * as settings from './views/settings.js';
import * as admin from './views/admin.js';

const ROUTES = { '': history, history, trainings: detail, exercises, training, settings, plans, admin };
const app = document.getElementById('app');
let current = login;
login.onRefresh(() => refresh());
let homeHash = '#/'; // the Home tab returns to the month last shown

export const currentView = () => current;

function resolve() {
  const [name = '', param = null, sub = null] = location.hash.replace(/^#\/?/, '').split('/');
  if (!state.user || state.relogin) return [login, null];
  // An exercise's page (its progress; the old #/progress/12 too), its details (…/edit), a new one
  if (name === 'exercises' && param) return param === 'new' || sub === 'edit' ? [exerciseEdit, param] : [exercise, param];
  if (name === 'progress') return param ? [exercise, param] : [exercises, null];
  if (name === 'plans' && param) return [planEdit, param];
  return [ROUTES[name] ?? home, param];
}

/** Renders the current screen again, keeping the scroll position. */
export function refresh() {
  const [view, param] = resolve();
  current = view;
  if (view === history) homeHash = location.hash || '#/';
  const inApp = state.user && !state.relogin;
  const banner = state.sessionLost && !state.relogin
    ? '<div class="relogin"><span>Logged out. Your changes stay on this phone until you log in again.</span><button class="btn ink" data-relogin>Log in</button></div>'
    : '';
  const notNow = state.relogin ? '<button class="btn wide" data-norelogin>Not now</button>' : '';
  app.innerHTML = banner + view.render(param) + notNow + (inApp ? navBar(location.hash, homeHash) : '');
  view.mount?.(app, param);
  fitAll(app);
  tickTimers();
}

// Leaving a screen with unsaved changes (a view's unsaved()) asks first: a tap
// on a link (the back arrow, a tab) or the Start tab waits for the answer.
let leaving = false;
app.addEventListener('click', async ev => {
  if (leaving || !current.unsaved?.()) return;
  const link = ev.target.closest('a[href^="#"], [data-start]');
  if (!link || !app.contains(link)) return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
  if (!(await mayLeave())) return;
  leaving = true;
  try {
    link.click(); // the same tap again, now let through
  } finally {
    leaving = false;
  }
}, true);

/** True if the screen may be left: no unsaved changes, or the answer was to drop them. */
async function mayLeave() {
  if (!current.unsaved?.()) return true;
  const ok = await confirmDialog({ title: 'Leave without saving?', text: 'Your changes will be lost.', ok: 'Leave', cancel: 'Keep editing' });
  if (ok) current.discard?.();
  return ok;
}

/** Goes to `hash` as a tap on a link would, from outside the screen (a sheet): asking first about unsaved changes. */
export async function goAsking(hash) {
  if (await mayLeave()) go(hash);
}

export function go(hash) {
  if (location.hash === hash) refresh();
  else location.hash = hash;
}

// Going back to the screen you came from (an exercise list after editing
// one, History after a training, …) returns to where you had scrolled.
const trail = []; // [{ hash, y }] of the screens that led here

/** Where a sub-page's back arrow goes: the screen it was opened from, else `fallback`. */
export const backTo = fallback => trail.at(-1)?.hash || fallback;

// The app restores scroll positions itself. WebKit (iPhone) can otherwise move
// the page again after the hashchange, so the position is set once more after layout.
window.history.scrollRestoration = 'manual';
function scrollToY(y) {
  window.scrollTo(0, y);
  if (!y) return;
  const again = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); };
  requestAnimationFrame(again);
  setTimeout(again, 120);
}

window.addEventListener('hashchange', ev => {
  current?.leave?.();
  const from = new URL(ev.oldURL).hash;
  const back = trail.at(-1)?.hash === location.hash ? trail.pop() : null;
  if (!back) {
    trail.push({ hash: from, y: window.scrollY });
    if (trail.length > 20) trail.shift();
  }
  const [view, param] = resolve();
  view.enter?.(param);
  refresh();
  scrollToY(back ? back.y : 0);
});
