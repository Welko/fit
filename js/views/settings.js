import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { parseNumber } from '../format.js';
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
    <button class="btn wide reload" data-act="connectAi">Connect an AI app</button>
    ${connectedApps()}
    <button class="btn wide reload" data-act="reload">Reload app</button>
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(state.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>`;
}

export function input(el) {
  if (!el.dataset.goal) return;
  const sets = Math.min(200, Math.round(parseNumber(el.value) ?? 0));
  setGoal(Number(el.dataset.goal), sets || null);
}

/** How to add Reps to Claude or another AI app (MCP connector). */
function connectSheet() {
  const html = `<p class="small mute">Let an AI app read and log your trainings. Works in apps that support MCP connectors, like Claude.</p>
    <div class="mcpurl">${esc(MCP_URL)}</div>
    <button class="btn ink wide" data-copy>Copy link</button>
    <ol class="steps">
      <li>In Claude on the web: Settings → Connectors → Add custom connector.</li>
      <li>Name it Reps and paste the link.</li>
      <li>Tap Connect, log in to Reps and tap Allow.</li>
    </ol>
    <p class="small mute">It then works in the Claude app on your phone too. In other apps, add an MCP server with this link.</p>
    <a class="btn wide" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open Claude</a>`;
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
