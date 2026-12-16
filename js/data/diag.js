// A short log of what the app did with the connection and the phone's storage,
// kept on the phone, so a problem can be looked at after it happened
// (Admin page → Connection log). Nothing here is sent anywhere.
const KEY = 'reps.log';
const MAX = 300;
const STALL_MS = 1000; // the screen did not respond for this long

let lines = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? [];
  } catch {
    return [];
  }
})();
let saveTimer = null;

const stamp = ms => new Date(ms).toISOString().slice(5, 19).replace('T', ' ');

/** Adds a line: log('net', 'offline'). */
export function log(kind, text) {
  lines.push(`${stamp(Date.now())} ${kind} ${text}`);
  if (lines.length > MAX) lines = lines.slice(-MAX);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1000);
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    // storage full or blocked: the log is only a help
  }
}

export const logText = () => lines.join('\n');

// Stalls: a timer that should tick every half second notices when the page
// could not run for a while (busy, or frozen by the phone in the background).
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  if (now - last > STALL_MS + 500 && !document.hidden) log('stall', `${now - last - 500} ms`);
  last = now;
}, 500);

document.addEventListener('visibilitychange', () => {
  last = Date.now();
  log('app', document.hidden ? 'hidden' : 'visible');
  if (document.hidden) save();
});
addEventListener('pagehide', save);
addEventListener('online', () => log('net', 'browser says online'));
addEventListener('offline', () => log('net', 'browser says offline'));
addEventListener('error', ev => log('error', `${ev.message} ${ev.filename?.split('/').pop() ?? ''}:${ev.lineno ?? ''}`));
addEventListener('unhandledrejection', ev => log('error', `unhandled: ${ev.reason?.message ?? ev.reason}`));
log('app', `start ${navigator.onLine ? 'online' : 'offline'}`);
