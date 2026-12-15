import { db, must } from '../supabase.js';
import { esc } from '../dom.js';
import { parseNumber } from '../format.js';
import { icon } from '../icons.js';
import { roundKg } from '../data/changes.js';
import { unresolved } from '../data/issues.js';
import { saveLater } from '../data/queue.js';
import { openIssues } from '../ui/issues-sheet.js';
import { toast } from '../ui/toast.js';
import { state } from '../data/state.js';
import { setGoal } from '../data/goals.js';
import { flushSaves } from '../data/queue.js';
import { putCache } from '../data/local.js';
import { backTo, refresh } from '../router.js';
import { dot, topBar } from '../ui/parts.js';
import { openSheet } from '../ui/dialog.js';

const MCP_URL = `${window.REPS_CONFIG.supabaseUrl}/functions/v1/mcp`;

// AI apps connected through the MCP server (OAuth). Empty while the OAuth server is off.
let grants = [];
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
    <section class="card stepset">
      <div class="name">Weights</div>
      <div class="small mute">How much each step of the weight dial adds.</div>
      <label class="goalrow"><span>Weight step</span>
        <input inputmode="decimal" data-step value="${fmtKg(state.profile.weightStep)}" aria-label="Weight step in kg">
        <span class="u">kg</span></label>
    </section>
    ${watchSection()}
    ${issuesButton()}
    <button class="btn wide reload" data-act="connectAi">Connect an AI app</button>
    ${connectedApps()}
    <button class="btn wide reload" data-act="reload">Reload app</button>
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(state.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>`;
}

/** Watch settings: only for people with a watch connected (none can be yet: the watch app comes later). The weight step above applies to the watch too. */
function watchSection() {
  const watch = state.profile.watch; // { name, since } once a watch is connected
  if (!watch) return '';
  return `<section class="card stepset">
      <div class="name">Watch</div>
      <div class="small mute">${esc(watch.name)} · connected ${esc(watch.since)}</div>
      <button class="btn wide" data-act="disconnectWatch">Disconnect watch</button>
    </section>`;
}

/** Only when there is an issue; a warning while any is unresolved. */
function issuesButton() {
  if (!state.issues.length) return '';
  const open = unresolved().length;
  return open
    ? `<button class="btn wide reload warnbtn" data-act="issues">${icon('warn', 22, 'w')} Unsaved changes <span class="cnt">${open}</span></button>`
    : '<button class="btn wide reload" data-act="issues">Unsaved changes</button>';
}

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
  state.profile.weightStep = kg;
  saveLater(state.profile, () => db.from('profiles').update({ weight_step: kg }).eq('id', state.user.id).then(must));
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
    await flushSaves();
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update().catch(() => {});
    location.reload();
  },
  async disconnect(el) {
    const { error } = await db.auth.oauth.revokeGrant({ clientId: el.dataset.client });
    if (error) throw error;
    grants = grants.filter(g => g.client?.id !== el.dataset.client);
    refresh();
  },
  async logOut() {
    await flushSaves();
    // Only this device; main.js shows the login screen.
    await putCache('load', null).catch(console.warn); // unsent trainings stay until they reach the server
    await db.auth.signOut({ scope: 'local' });
  },
};
