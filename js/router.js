// Screens are picked from the URL hash: #/history/2026-11, #/exercises/12, …
// Each view module exports render(param) and optionally enter, mount,
// actions (keyed by data-act), input, change and submit.
import { state, currentTraining } from './data/state.js';
import { navBar, tickTimers } from './ui/parts.js';
import { fitAll } from './ui/grow.js';
import * as login from './views/login.js';
import * as history from './views/history.js';
import * as detail from './views/detail.js';
import * as progress from './views/progress.js';
import * as exercises from './views/exercises.js';
import * as exerciseEdit from './views/exercise-edit.js';
import * as training from './views/training.js';
import * as plans from './views/plans.js';
import * as planEdit from './views/plan-edit.js';
import * as settings from './views/settings.js';
import * as admin from './views/admin.js';

const ROUTES = { '': history, history, trainings: detail, progress, exercises, training, settings, plans, admin };
const app = document.getElementById('app');
let current = login;
login.onRefresh(() => refresh());
let homeHash = '#/'; // the Home tab returns to the month last shown

export const currentView = () => current;

function resolve() {
  const [name = '', param = null] = location.hash.replace(/^#\/?/, '').split('/');
  if (!state.user || state.relogin) return [login, null];
  if (name === 'exercises' && param) return [exerciseEdit, param];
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
