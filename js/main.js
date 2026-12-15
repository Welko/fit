import { db } from './supabase.js';
import { esc } from './dom.js';
import { state, resetState } from './data/state.js';
import { loadAll } from './data/load.js';
import { flushSaves } from './data/queue.js';
import { currentView, go, refresh } from './router.js';
import { currentTraining } from './data/state.js';
import { startTraining } from './data/trainings.js';
import { onRemote, syncAll } from './data/sync.js';
import { checkRunning, listen, stop } from './data/live.js';
import { loadIssues } from './data/issues.js';
import { tickTimers } from './ui/parts.js';
import { toast, toastError } from './ui/toast.js';
import { fit } from './ui/grow.js';
import { fmtSeconds, fmtTyped, parseDuration } from './format.js';
import './ui/viewer.js';
import './ui/dial.js';

const app = document.getElementById('app');
const RELOAD_AFTER_MS = 60_000;
let started = false;

/** Runs a view handler. Buttons stay disabled while an async handler works. */
function run(handler, el, ev) {
  if (!handler) return;
  let result;
  try {
    result = handler(el, ev);
  } catch (error) {
    toastError(error);
    return;
  }
  if (!(result instanceof Promise)) return;
  const buttons = el.tagName === 'FORM' ? [...el.querySelectorAll('button')] : el.tagName === 'BUTTON' ? [el] : [];
  buttons.forEach(b => { b.disabled = true; });
  result.catch(toastError).finally(() => buttons.forEach(b => { b.disabled = false; }));
}

app.addEventListener('click', ev => {
  const start = ev.target.closest('[data-start]');
  if (start) {
    ev.preventDefault();
    return run(startAndOpen, start);
  }
  const el = ev.target.closest('[data-act]');
  if (el && !el.disabled) run(currentView().actions?.[el.dataset.act], el, ev);
});
app.addEventListener('input', ev => {
  if (ev.target.matches('textarea.grow')) fit(ev.target);
  if (ev.target.matches('input[data-duration]')) ev.target.value = fmtTyped(ev.target.value); // 130 → 1:30
  run(currentView().input, ev.target, ev);
});
// Tapping a number field selects its number, so typing replaces it.
app.addEventListener('focusin', ev => {
  const el = ev.target;
  if (!el.matches('input[inputmode="numeric"], input[inputmode="decimal"]')) return;
  // Safari moves the caret after focus: select now and again once it has.
  el.setSelectionRange(0, el.value.length);
  setTimeout(() => {
    if (document.activeElement === el) el.setSelectionRange(0, el.value.length);
  }, 0);
});
app.addEventListener('change', ev => {
  const el = ev.target;
  if (el.matches('input[data-duration]') && el.value) el.value = fmtSeconds(parseDuration(el.value)); // 0:90 → 1:30
  run(currentView().change, el, ev);
});
app.addEventListener('submit', ev => {
  ev.preventDefault();
  run(currentView().submit, ev.target, ev);
});

/** The Start tab starts a training right away. */
function startAndOpen() {
  if (!currentTraining()) startTraining();
  go('#/training');
}

async function load() {
  app.innerHTML = '<p class="loading">Loading…</p>';
  try {
    await loadAll();
    refresh();
  } catch (error) {
    console.error(error);
    app.innerHTML = `<div class="empty"><p>Could not load your data.</p><p class="small">${esc(error.message)}</p>
      <button class="btn" id="retry">Try again</button></div>`;
    document.getElementById('retry').onclick = load;
  }
}

async function onSession(session) {
  const user = session?.user ?? null;
  if (started && user?.id === state.user?.id) return;
  started = true;
  resetState();
  state.user = user;
  stop();
  if (user) {
    await load();
    listen(user.id);
  } else refresh();
}

/** Re-renders, but not while typing (it would close the keyboard): then once typing ends. */
function refreshSoon() {
  const typing = document.activeElement?.matches('input, textarea');
  if (!typing) refresh();
  else document.activeElement.addEventListener('blur', () => setTimeout(refreshSoon, 0), { once: true });
}

// Changes made elsewhere (the watch, another phone).
onRemote(kind => {
  if (!state.user) return;
  if (kind === 'new' || kind === 'loaded') {
    loadAll().then(() => {
      if (kind === 'new') toast('A training was started on another device.');
      refreshSoon();
    }, console.warn);
  } else if (kind === 'issues') loadIssues().then(refreshSoon, console.warn);
  else {
    if (kind === 'discarded') toast('This training was discarded on another device.');
    if (kind === 'finished') toast('This training was finished on another device.');
    refreshSoon();
  }
});

// Supabase advises not to call it from inside this callback, hence setTimeout.
db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));

// Save before the phone suspends the app; reload when it comes back later.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    flushSaves();
    syncAll();
    return;
  }
  syncAll();
  if (state.user) checkRunning();
  if (!state.user || Date.now() - hiddenAt < RELOAD_AFTER_MS) return;
  await flushSaves();
  loadAll().then(refresh, console.warn);
});

setInterval(tickTimers, 1000);

// Lets the app open without a connection (see sw.js). A home-screen app has no
// reload button, so it looks for a new version whenever it comes to the front
// and reloads itself once one is installed (unless you are typing).
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(registration => {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  }, console.warn);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install: this page is already current
    const reload = async () => {
      await flushSaves();
      location.reload();
    };
    if (!document.activeElement?.matches('input, textarea')) reload();
    else document.activeElement.addEventListener('blur', reload, { once: true });
  });
}
