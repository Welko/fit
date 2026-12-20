import { call, db } from '../supabase.js';
import { esc } from '../dom.js';
import { parseNumber, plural } from '../format.js';
import { icon } from '../icons.js';
import { roundKg } from '../data/changes.js';
import { needsLook } from '../data/issues.js';
import { openIssues } from '../ui/issues-sheet.js';
import { toast } from '../ui/toast.js';
import { state } from '../data/state.js';
import { setGoal, setWeightStep } from '../data/goals.js';
import { failed, waiting } from '../data/outbox.js';
import { pendingTrainings } from '../data/sync.js';
import { netStatus, onStatus } from '../data/net.js';
import { forgetMirror, saveMirror } from '../data/mirror.js';
import { backTo, currentView, refresh } from '../router.js';
import { dot, topBar } from '../ui/parts.js';
import { openSheet } from '../ui/dialog.js';

const MCP_URL = `${window.REPS_CONFIG.supabaseUrl}/functions/v1/mcp`;

// AI apps connected through the MCP server (OAuth). Empty while the OAuth server is off.
let grants = [];
// Watches (Garmin app, Apple Watch page) connected with a code (0021): { id, name, connected_at }.
let watches = [];
let asked = false;

export function enter() {
  asked = false;
}

/** Asks for the connected apps once per visit (also when the app opens on this screen). */
export function mount() {
  if (asked) return;
  asked = true;
  db.auth.oauth.listGrants().then(({ data, error }) => {
    grants = error ? [] : data ?? [];
    if (grants.length) refresh();
  }, console.warn);
  loadWatches();
}

function loadWatches() {
  db.from('watches').select('id, name, connected_at').order('connected_at').then(({ data, error }) => {
    const next = error ? watches : data ?? [];
    const changed = JSON.stringify(next) !== JSON.stringify(watches);
    watches = next;
    if (changed && currentView().render === render) refresh();
  }, console.warn);
}

const connectedApps = () => (grants.length
  ? `<section class="card apps">
      <div class="name">Connected apps</div>
      <div class="small mute">AI apps that can read and log your trainings.</div>
      ${grants.map(g => `<div class="approw"><span>${esc(g.client?.name || 'App')}</span>
        <button class="btn" data-act="disconnect" data-client="${esc(g.client?.id)}">Disconnect</button></div>`).join('')}
    </section>`
  : '');

export function render() {
  return `${topBar('Settings', backTo('#/'))}
    <section class="card goalset">
      <div class="name">Weekly goals</div>
      <div class="small mute">Sets per week. Leave empty for no goal. They show as rings in History.</div>
      ${state.categories.map(c => `<label class="goalrow">${dot(c.id)}<span>${esc(c.name)}</span>
        <input inputmode="numeric" data-goal="${c.id}" value="${state.goals[c.id] ?? ''}" placeholder="–" aria-label="${esc(c.name)} sets per week">
        <span class="u">sets</span></label>`).join('')}
    </section>
    <section class="card stepset oneline">
      <label class="goalrow"><span>Weight step</span>
        <input inputmode="decimal" data-step value="${fmtKg(state.profile.weightStep)}" aria-label="Weight step in kg">
        <span class="u">kg</span></label>
    </section>
    ${watchSection()}
    <p class="small mute notsaved" id="notSaved">${esc(notSavedLine())}</p>
    <div id="issuesButton">${issuesButton()}</div>
    <button class="btn wide reload" data-act="connectAi">Connect an AI app</button>
    ${connectedApps()}
    <button class="btn wide reload" data-act="reload">Reload app</button>
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(state.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>`;
}

const fmtDate = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Smart watches: the connected ones, with Disconnect; Add Apple Watch / Add Garmin open a sheet for the code the watch shows. The weight step above applies to watches too. */
function watchSection() {
  return `<section class="card apps watchset">
      <div class="name">Smart watches</div>
      ${watches.map(w => `<div class="approw"><span>${esc(w.name)}<br><span class="small mute">Connected ${esc(fmtDate(w.connected_at))}</span></span>
        <button class="btn" data-act="disconnectWatch" data-watch="${w.id}">Disconnect</button></div>`).join('')}
      <div class="choice watchadd"><button class="btn" data-act="appleWatch">Add Apple Watch</button><button class="btn" data-act="garmin">Add Garmin</button></div>
    </section>`;
}

// The Apple Watch has no app store app: Reps runs in its web view, opened from a link.
const WATCH_URL = 'https://welko.github.io/fit/watch.html';

/** Add a watch: how to start on the watch, then the code it shows, then Allow or Deny (like the Share sheet). */
function pairSheet(kind) {
  const steps = kind === 'apple'
    ? `<ol class="small watchsteps">
        <li>Send yourself this link, e.g. in Messages:
          <div class="linkrow"><input class="watchlink" readonly value="${WATCH_URL.replace('https://', '')}" aria-label="Link for the watch" data-watchlink>
            <button class="btn" data-sharelink>Share</button></div></li>
        <li>On the watch, open that message and tap the link. Tap <b>Connect</b>.</li>
        <li>Type the code the watch shows:</li>
      </ol>`
    : '<p class="small mute">On your watch, open Reps and tap Log in. Type the code it shows:</p>';
  const html = `${steps}
    <input class="paircode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" aria-label="Code on the watch" data-paircode>
    <p class="small pairmsg" role="status" data-pairmsg></p>
    <div class="choice"><button class="btn" data-pair="deny">Deny</button><button class="btn ink" data-pair="allow">Allow</button></div>`;
  let busy = false;
  openSheet(kind === 'apple' ? 'Add an Apple Watch' : 'Add a Garmin watch', html, {
    async onClick(ev, close) {
      if (ev.target.closest('[data-watchlink]')) {
        ev.target.select(); // ready to copy
        return;
      }
      if (ev.target.closest('[data-sharelink]')) {
        // The iPhone's share sheet (Messages, Mail, …); else the link is copied.
        if (navigator.share) navigator.share({ url: WATCH_URL }).catch(() => {});
        else navigator.clipboard?.writeText(WATCH_URL).then(() => toast('Link copied.'), () => {});
        return;
      }
      const button = ev.target.closest('[data-pair]');
      if (!button || busy) return;
      const sheet = button.closest('.sheet');
      const msg = sheet.querySelector('[data-pairmsg]');
      const code = sheet.querySelector('[data-paircode]').value.replace(/\D/g, '');
      if (code.length !== 6) {
        msg.textContent = 'The code has 6 digits.';
        return;
      }
      const allow = button.dataset.pair === 'allow';
      busy = true;
      msg.textContent = allow ? 'Connecting…' : 'Denying…';
      try {
        const name = await call(db.rpc('watch_pair_answer', { p_code: code, p_allow: allow }));
        if (!name) {
          msg.textContent = 'No watch is waiting with this code. Check it, or start again on the watch.';
          return;
        }
        toast(allow ? `${name} connected. It loads your plans now.` : `${name} was not connected.`);
        close();
        if (allow) setTimeout(loadWatches, 4000); // the watch takes its login within a few seconds
      } catch (error) {
        msg.textContent = /Too many/.test(error.message) ? error.message : 'No connection. Try again.';
      } finally {
        busy = false;
      }
    },
    onClose() {},
  });
  document.querySelector('[data-paircode]')?.focus();
}

/** Only when there is something in the list; a warning while anything in it is open. */
function issuesButton() {
  if (!state.issues.length && !failed().length) return '';
  const open = needsLook();
  return open
    ? `<button class="btn wide reload warnbtn" data-act="issues">${icon('warn', 22, 'w')} Unsaved changes <span class="cnt">${open}</span></button>`
    : '<button class="btn wide reload" data-act="issues">Unsaved changes</button>';
}

/** Logged out by tapping Log out (not because the login expired). */
export let loggingOut = false;
export const resetLoggingOut = () => { loggingOut = false; };

/** Only while changes wait for a connection: they are kept on the phone and saved by themselves. */
function notSavedLine() {
  const left = waiting().length + pendingTrainings();
  if (!left || state.sessionLost || !netStatus().offline) return '';
  return `${plural(left, 'change')} not saved yet. ${left === 1 ? 'It' : 'They'}’ll save when you’re online.`;
}

/** Both change while Settings is open (a change saved or refused): updated in place, keeping the keyboard open. */
function updateNotSaved() {
  const el = document.getElementById('notSaved');
  if (el) el.textContent = notSavedLine();
  const button = document.getElementById('issuesButton');
  if (button) button.innerHTML = issuesButton();
}
onStatus(() => {
  if (currentView().render === render) updateNotSaved();
});

const fmtKg = kg => String(Number(kg)).replace('.', (1.5).toLocaleString().charAt(1));

export function change(el) {
  if (!el.matches('[data-step]')) return;
  const kg = roundKg(parseNumber(el.value));
  if (!(kg > 0 && kg <= 20)) {
    el.value = fmtKg(state.profile.weightStep);
    toast('The step must be more than 0 and at most 20 kg.');
    return;
  }
  el.value = fmtKg(kg);
  setWeightStep(kg);
}

export function input(el) {
  if (!el.dataset.goal) return;
  const sets = Math.min(200, Math.round(parseNumber(el.value) ?? 0));
  setGoal(Number(el.dataset.goal), sets || null);
}

/** How to add Reps to an AI app (MCP connector). */
function connectSheet() {
  const html = `<p class="small mute">Let an AI app read and log your trainings. Works in apps that support MCP connectors.</p>
    <div class="mcpurl">${esc(MCP_URL)}</div>
    <button class="btn ink wide" data-copy>Copy link</button>
    <ol class="steps">
      <li>In your AI app, open its settings and find connectors (or MCP servers).</li>
      <li>Add a new one, name it Reps and paste the link.</li>
      <li>Connect, log in to Reps and tap Allow.</li>
    </ol>`;
  openSheet('Connect an AI app', html, {
    onClick(ev) {
      const copy = ev.target.closest('[data-copy]');
      if (!copy) return;
      navigator.clipboard.writeText(MCP_URL).then(() => { copy.textContent = 'Copied ✓'; }, () => { copy.textContent = 'Select the link above to copy it'; });
    },
    onClose() {},
  });
}

export const actions = {
  issues() {
    openIssues({ all: true, onClose: () => refresh() });
  },
  connectAi() {
    connectSheet();
  },
  /** Loads the newest version of the app (a home-screen app has no reload button). */
  async reload() {
    await saveMirror();
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update().catch(() => {});
    location.reload();
  },
  garmin() {
    pairSheet('garmin');
  },
  appleWatch() {
    pairSheet('apple');
  },
  async disconnectWatch(el) {
    await call(db.rpc('disconnect_watch', { p_id: Number(el.dataset.watch) }));
    watches = watches.filter(w => w.id !== Number(el.dataset.watch));
    refresh();
    toast('Disconnected. What it logged stays.');
  },
  async disconnect(el) {
    const { error } = await db.auth.oauth.revokeGrant({ clientId: el.dataset.client });
    if (error) throw error;
    grants = grants.filter(g => g.client?.id !== el.dataset.client);
    refresh();
  },
  async logOut() {
    const left = waiting().length + pendingTrainings();
    if (left) toast(`${plural(left, 'change')} not saved yet. They stay on this phone and save after you log in again.`);
    // The copy of the data is forgotten (as before); changes on their way stay until the next login.
    state.loaded = false; // no more copies written
    await forgetMirror(state.user.id);
    // Only this device; main.js shows the login screen.
    loggingOut = true;
    await db.auth.signOut({ scope: 'local' });
  },
};
