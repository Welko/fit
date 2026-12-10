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

// Illustrations redrawn after the first import: their earlier upload (before REDRAWN_AT) is replaced.
const REDRAWN = new Set([10, 22, 39, 49, 52, 53, 54, 58, 59, 66, 67, 68, 73, 74, 75, 85, 87, 105, 109, 110]);
const REDRAWN_AT = Date.UTC(2026, 11, 10, 12, 45);
const uploadedAt = path => Number(path.split('/').pop().split('.')[0]);
const needsIllustration = ex => !ex.imagePath || (REDRAWN.has(ex.id) && uploadedAt(ex.imagePath) < REDRAWN_AT);

export const actions = {
  // One-time import of the drawn exercise illustrations (illustrations/<id>.jpg) for exercises
  // that have no image yet, or a redrawn one. Remove once done.
  async importIllustrations(el) {
    el.disabled = true;
    let done = 0;
    try {
      for (const ex of state.exercises.filter(needsIllustration)) {
        const res = await fetch(`illustrations/${ex.id}.jpg`, { cache: 'no-cache' });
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
