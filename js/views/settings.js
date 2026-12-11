import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { parseNumber } from '../format.js';
import { state } from '../data/state.js';
import { setColourBlind } from '../data/profile.js';
import { setGoal } from '../data/goals.js';
import { flushSaves } from '../data/queue.js';
import { backTo, refresh } from '../router.js';
import { colorVar, dot, topBar } from '../ui/parts.js';

export function render() {
  const on = state.profile.colourBlind;
  const swatches = state.categories.map(c => `<i style="${colorVar(c.id)}"></i>`).join('');
  return `${topBar('Settings', backTo('#/'))}
    <button class="switch" role="switch" aria-checked="${on}" data-act="colourBlind">
      <span class="text">
        <span class="name">Colour-blind mode</span><br>
        <span class="small mute">Stronger, more distinct category colours</span>
        <span class="swatches">${swatches}</span>
      </span>
      <span class="k"></span>
    </button>
    <section class="card goalset">
      <div class="name">Weekly goals</div>
      <div class="small mute">Sets per week. Leave empty for no goal. They show as rings in History.</div>
      ${state.categories.map(c => `<label class="goalrow">${dot(c.id)}<span>${esc(c.name)}</span>
        <input inputmode="numeric" data-goal="${c.id}" value="${state.goals[c.id] ?? ''}" placeholder="–" aria-label="${esc(c.name)} sets per week">
        <span class="u">sets</span></label>`).join('')}
    </section>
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
  colourBlind() {
    setColourBlind(!state.profile.colourBlind);
    refresh();
  },
  async logOut() {
    await flushSaves();
    // Only this device; main.js shows the login screen.
    await db.auth.signOut({ scope: 'local' });
  },
};
