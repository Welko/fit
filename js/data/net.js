// One sender for everything that goes to the server. Changes are first kept
// on the phone (outbox.js, sync.js); this sends them one request at a time, in
// rounds. A round stops at the first request without an answer, and the next
// one waits a little longer each time (2 s up to a minute), or starts at once
// when the phone says it is online again or the app comes back to the front.
// Nothing on screen ever waits for a round.
import { log } from './diag.js';

const BACKOFF_MS = [2_000, 5_000, 10_000, 20_000, 30_000, 60_000];
const HEARTBEAT_MS = 60_000; // a round now and then while something is waiting, whatever happened

const workers = []; // async () => void, run in order; throw a RequestError ('network'/'auth') to end the round
const pendingChecks = []; // () => boolean: is anything waiting?
const listeners = new Set();
let running = false;
let again = false;
let timer = null;
let failures = 0;
let lastTry = 0;
let paused = false;
const MIN_GAP_MS = 5_000; // while there is no connection, changes start a try at most this often
const status = { sending: false, offline: false, lastOk: 0, error: null };

/** Adds a step to every round. `hasWork` tells whether it has anything to send. */
export function register(worker, hasWork) {
  workers.push(worker);
  pendingChecks.push(hasWork);
}

export const hasWork = () => pendingChecks.some(check => check());
export const netStatus = () => status;

/** Calls fn() whenever the sending status changes. */
export function onStatus(fn) {
  listeners.add(fn);
}
const notify = () => listeners.forEach(fn => fn(status));

/** Starts a round after `delay` ms (sooner if one is already due sooner). */
export function kick(delay = 0) {
  if (paused) return;
  if (failures) delay = Math.max(delay, lastTry + MIN_GAP_MS - Date.now());
  if (timer && timer.at <= Date.now() + delay) return;
  clearTimeout(timer?.id);
  timer = { at: Date.now() + delay, id: setTimeout(round, delay) };
}

/** No sending while logged out (the changes stay on the phone). */
export function setPaused(on) {
  paused = on;
  if (on) {
    clearTimeout(timer?.id);
    timer = null;
  } else kick(0);
}

/** Tries again at once: the connection may be back. */
export function retryNow() {
  failures = 0;
  kick(0);
}

async function round() {
  timer = null;
  if (paused) return;
  if (running) {
    again = true;
    return;
  }
  if (navigator.onLine === false) {
    // The phone knows it is offline (e.g. flight mode): wait for 'online'.
    setOffline(true, null);
    return;
  }
  running = true;
  lastTry = Date.now();
  const had = hasWork();
  status.sending = had;
  notify();
  try {
    for (const worker of workers) await worker();
    failures = 0;
    if (had) {
      status.lastOk = Date.now(); // the server answered
      setOffline(false, null);
    }
  } catch (error) {
    failures++;
    const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1];
    log('net', `${error.kind ?? 'error'}: ${error.message} · again in ${wait / 1000} s`);
    setOffline(error.kind === 'network', error);
    kick(wait);
  } finally {
    running = false;
    status.sending = false;
    notify();
    if (again) {
      again = false;
      kick(0);
    }
  }
}

function setOffline(offline, error) {
  if (status.offline !== offline) log('net', offline ? 'offline' : 'online');
  status.offline = offline;
  status.error = error;
}

addEventListener('online', retryNow);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) retryNow();
  else if (hasWork()) kick(0); // one last try before the phone suspends the app
});
setInterval(() => {
  if (hasWork() && !running && !timer) kick(0);
}, HEARTBEAT_MS);
