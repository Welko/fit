import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { parseNumber } from '../format.js';
import { state } from '../data/state.js';
import { setGoal } from '../data/goals.js';
import { flushSaves } from '../data/queue.js';
import { putCache } from '../data/local.js';
import { backTo } from '../router.js';
import { dot, topBar } from '../ui/parts.js';

export function render() {
  return `${topBar('Settings', backTo('#/'))}
    <section class="card goalset">
      <div class="name">Weekly goals</div>
      <div class="small mute">Sets per week. Leave empty for no goal. They show as rings in History.</div>
      ${state.categories.map(c => `<label class="goalrow">${dot(c.id)}<span>${esc(c.name)}</span>
        <input inputmode="numeric" data-goal="${c.id}" value="${state.goals[c.id] ?? ''}" placeholder="–" aria-label="${esc(c.name)} sets per week">
        <span class="u">sets</span></label>`).join('')}
    </section>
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

export const actions = {
  /** Loads the newest version of the app (a home-screen app has no reload button). */
  async reload() {
    await flushSaves();
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update().catch(() => {});
    location.reload();
  },
  async logOut() {
    await flushSaves();
    // Only this device; main.js shows the login screen.
    await putCache('load', null).catch(console.warn); // unsent trainings stay until they reach the server
    await db.auth.signOut({ scope: 'local' });
  },
};
