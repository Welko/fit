import { log } from './data/diag.js';
import { db } from './supabase.js';
import { esc } from './dom.js';
import { state, resetState } from './data/state.js';
import { openLocal, refreshFromServer } from './data/load.js';
import { currentView, go, refresh } from './router.js';
import { currentTraining } from './data/state.js';
import { startTraining } from './data/trainings.js';
import { onRemote } from './data/sync.js';
import { onStatus, setPaused } from './data/net.js';
import { saveMirror } from './data/mirror.js';
import { checkRunning, listen, stop } from './data/live.js';
import { loadIssues } from './data/issues.js';
import { loggingOut, resetLoggingOut } from './views/settings.js';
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
  if (ev.target.closest('[data-relogin]')) {
    state.relogin = true; // the login screen, over the app
    return refresh();
  }
  if (ev.target.closest('[data-norelogin]')) {
    state.relogin = false;
    return refresh();
  }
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

/**
 * Shows the copy on the phone at once (also without a connection), then the
 * server's newest data. Only the first login on a phone waits for the server.
 */
async function load() {
  const fromPhone = await openLocal().catch(error => {
    log('load', `phone copy: ${error.message}`);
    return false;
  });
  if (fromPhone) {
    refresh();
    refreshInBackground();
    return;
  }
  app.innerHTML = '<p class="loading">Loading…</p>';
  try {
    await refreshFromServer();
    refresh();
  } catch (error) {
    log('load', `first load: ${error.message}`);
    app.innerHTML = `<div class="empty"><p>Could not load your data.</p><p class="small">${esc(error.message)}</p>
      <button class="btn" id="retry">Try again</button></div>`;
    document.getElementById('retry').onclick = load;
  }
}

let refreshing = null;
let refreshMissed = false; // the last try had no answer: try again once the server answers

function refreshInBackground() {
  if (refreshing || !state.loaded || state.sessionLost) return refreshing;
  refreshing = refreshFromServer().then(changed => {
    refreshMissed = false;
    if (changed) refreshSoon();
  }, error => {
    refreshMissed = true;
    log('load', `refresh: ${error.message}`);
  }).finally(() => { refreshing = null; });
  return refreshing;
}
onStatus(status => {
  if (refreshMissed && !status.offline && !status.sending && status.lastOk) refreshInBackground();
});

// Who used the app last on this phone, so it can open with their data even if
// the login is gone when it starts (expired or revoked). Forgotten on Log out.
const LAST_USER = 'reps.lastUser';
const lastUser = () => {
  try {
    return JSON.parse(localStorage.getItem(LAST_USER));
  } catch {
    return null;
  }
};
function rememberUser(user) {
  try {
    if (user) localStorage.setItem(LAST_USER, JSON.stringify({ id: user.id, email: user.email }));
    else localStorage.removeItem(LAST_USER);
  } catch {
    // private mode: the app simply asks for a login
  }
}

async function onSession(session) {
  const user = session?.user ?? null;
  if (!started && !user && lastUser()) {
    // Opened with the login gone: go on with what is on the phone, if there is anything.
    started = true;
    state.user = lastUser();
    state.sessionLost = true;
    setPaused(true);
    log('auth', 'opened without a login');
    if (await openLocal().catch(() => false)) return refresh();
    resetState();
    rememberUser(null);
    return refresh();
  }
  if (state.sessionLost && user?.id === state.user?.id) {
    // Logged in again after the login expired: everything kept on the phone goes now.
    log('auth', 'logged in again');
    Object.assign(state, { sessionLost: false, relogin: false });
    setPaused(false);
    listen(user.id);
    refresh();
    refreshInBackground();
    return;
  }
  if (started && user?.id === state.user?.id) return;
  if (!user && state.user && !loggingOut) {
    // Logged out without asking (the login expired or was revoked). The app goes
    // on with what is on the phone; changes wait until the next login.
    log('auth', 'session lost');
    state.sessionLost = true;
    setPaused(true);
    stop();
    refresh();
    return;
  }
  started = true;
  resetLoggingOut();
  resetState();
  rememberUser(user);
  state.user = user;
  stop();
  setPaused(!user);
  if (user) {
    log('auth', 'logged in');
    await load();
    listen(user.id);
  } else refresh();
}

/**
 * Re-renders for news from the server, but not while typing (it would close
 * the keyboard), dragging the dial or looking at a sheet: then once that ends.
 */
let refreshWaiting = false;
function refreshSoon() {
  if (document.activeElement?.matches('input, textarea')) {
    document.activeElement.addEventListener('blur', () => setTimeout(refreshSoon, 0), { once: true });
  } else if (document.querySelector('.scrim, .dial, .viewer')) {
    if (!refreshWaiting) {
      refreshWaiting = true;
      setTimeout(() => {
        refreshWaiting = false;
        refreshSoon();
      }, 1000);
    }
  } else refresh();
}

// Changes made elsewhere (the watch, another phone).
onRemote(kind => {
  if (!state.user) return;
  if (kind === 'new' || kind === 'loaded') {
    refreshInBackground()?.then(() => {
      if (kind === 'new' && currentTraining()) toast('A training was started on another device.');
    });
  } else if (kind === 'issues') loadIssues().then(refreshSoon, error => log('load', `issues: ${error.message}`));
  else {
    if (kind === 'discarded') toast('This training was discarded on another device.');
    if (kind === 'finished') toast('This training was finished on another device.');
    refreshSoon();
  }
});

// Supabase advises not to call it from inside this callback, hence setTimeout.
db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));

// Back in the front after a while: ask the server what changed meanwhile.
// (Sending what waits is net.js's job; the copy on the phone is mirror.js's.)
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  if (!state.user || state.sessionLost) return;
  checkRunning();
  if (Date.now() - hiddenAt >= RELOAD_AFTER_MS) refreshInBackground();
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
      await saveMirror();
      location.reload();
    };
    if (!document.activeElement?.matches('input, textarea')) reload();
    else document.activeElement.addEventListener('blur', reload, { once: true });
  });
}
