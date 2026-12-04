import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { state } from '../data/state.js';
import { setColourBlind } from '../data/profile.js';
import { flushSaves } from '../data/queue.js';
import { refresh } from '../router.js';
import { colorVar, topBar } from '../ui/parts.js';

export function render() {
  const on = state.profile.colourBlind;
  const swatches = state.categories.map(c => `<i style="${colorVar(c.id)}"></i>`).join('');
  return `${topBar('Settings')}
    <button class="switch" role="switch" aria-checked="${on}" data-act="colourBlind">
      <span class="text">
        <span class="name">Colour-blind mode</span><br>
        <span class="small mute">Stronger, more distinct category colours</span>
        <span class="swatches">${swatches}</span>
      </span>
      <span class="k"></span>
    </button>
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(state.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>`;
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
