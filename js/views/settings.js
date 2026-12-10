import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { state } from '../data/state.js';
import { setColourBlind } from '../data/profile.js';
import { flushSaves } from '../data/queue.js';
import { refresh } from '../router.js';
import { colorVar, topBar } from '../ui/parts.js';
import { uploadImage, signImages } from '../data/images.js';
import { toast, toastError } from '../ui/toast.js';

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
    ${state.profile.isEditor ? `<button class="btn" data-act="importIllustrations">Import illustrations</button>` : ''}
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(state.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>`;
}

export const actions = {
  // One-time import of the drawn exercise illustrations (illustrations/<id>.jpg) for exercises
  // that have no image yet. Remove once done.
  async importIllustrations(el) {
    el.disabled = true;
    let done = 0;
    try {
      for (const ex of state.exercises.filter(e => !e.imagePath)) {
        const res = await fetch(`illustrations/${ex.id}.jpg`);
        if (!res.ok) continue;
        const path = await uploadImage(ex.id, await res.blob());
        const { error } = await db.from('exercises').update({ image_path: path }).eq('id', ex.id);
        if (error) throw error;
        ex.imagePath = path;
        el.textContent = `Importing… ${++done}`;
      }
      await signImages(state.exercises.map(e => e.imagePath));
      toast(`Imported ${done} illustrations`);
    } catch (e) { toastError(e); }
    el.disabled = false;
    refresh();
  },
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
