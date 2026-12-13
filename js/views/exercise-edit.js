import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { state, canEdit, exerciseById, sameName } from '../data/state.js';
import { saveExercise, setFavourite } from '../data/exercises.js';
import { toThumbnail } from '../data/images.js';
import { colorVar, thumb, topBar } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { backTo, go, refresh } from '../router.js';

// Read-only (except the favourite star) unless you are an editor or added the exercise.
let draft = null; // unsaved edits of the exercise on screen

function draftFor(param) {
  if (draft?.param === param) return draft;
  const exercise = param === 'new' ? null : exerciseById(Number(param));
  draft = {
    param,
    found: param === 'new' || Boolean(exercise),
    id: exercise?.id ?? null,
    name: exercise?.name ?? '',
    categoryId: exercise?.categoryId ?? state.categories[0].id,
    measure: exercise?.measure ?? 'reps',
    imagePath: exercise?.imagePath ?? null,
    createdBy: exercise?.createdBy ?? null,
    photo: null, // new JPEG blob, uploaded on save
    photoUrl: null,
    favourite: exercise ? state.favourites.has(exercise.id) : false,
  };
  return draft;
}

export function enter() {
  draft = null;
}

export function render(param) {
  const d = draftFor(param);
  if (!d.found) return `${topBar('Exercise', backTo('#/exercises'))}<p class="mute">Exercise not found.</p>`;

  const editable = canEdit(d);
  const disabled = editable ? '' : 'disabled';
  const title = !d.id ? 'New exercise' : editable ? 'Edit exercise' : esc(d.name);
  const star = `<button class="ic fav${d.favourite ? ' on' : ''}" data-act="favourite" aria-pressed="${d.favourite}" aria-label="Favourite">${icon('star')}</button>`;
  const photo = thumb(d, { large: true, src: d.photoUrl ?? undefined });
  const photoPicker = editable
    ? `<span>${d.photo || d.imagePath ? 'Change' : 'Add'} photo</span><input type="file" accept="image/*" data-field="photo" hidden>`
    : '';
  const categories = state.categories.map(c => `<button data-act="category" data-id="${c.id}" class="${c.id === d.categoryId ? 'on' : ''}" style="${colorVar(c.id)}" ${disabled}>
      <i class="dot"></i>${esc(c.name)}
    </button>`);
  const measure = (value, text) => `<button data-act="measure" data-value="${value}" class="${d.measure === value ? 'on' : ''}" ${disabled}>${text}</button>`;

  return `${topBar(title, backTo('#/exercises'), star)}
    <label class="imgbox">${photo}${photoPicker}</label>
    ${editable ? '<p class="hint img-hint">Photos are cropped square and saved as a 256 px JPEG</p>' : ''}
    <label class="field">Name
      <input data-field="name" value="${esc(d.name)}" placeholder="e.g. Cable fly" autocomplete="off" maxlength="100" ${disabled}>
    </label>
    <div class="field">Category<div class="catpick">${categories.join('')}</div></div>
    <div class="field">Measured in<div class="seg2">${measure('reps', 'Reps')}${measure('time', 'Seconds')}</div></div>
    ${editable ? '<button class="btn ink wide" data-act="save">Save</button>' : ''}`;
}

export function input(el) {
  if (el.dataset.field === 'name') draft.name = el.value;
}

export async function change(el) {
  if (el.dataset.field !== 'photo' || !el.files[0]) return;
  draft.photo = await toThumbnail(el.files[0]);
  draft.photoUrl = URL.createObjectURL(draft.photo);
  refresh();
}

export const actions = {
  async favourite() {
    draft.favourite = !draft.favourite;
    refresh();
    if (draft.id) await setFavourite(draft.id, draft.favourite);
  },
  category(el) {
    draft.categoryId = Number(el.dataset.id);
    refresh();
  },
  measure(el) {
    draft.measure = el.dataset.value;
    refresh();
  },
  async save() {
    const name = draft.name.trim();
    if (!name) return toast('Give the exercise a name.');
    const existing = sameName(name, draft.id);
    if (existing) return toast(`“${existing.name}” already exists.`);
    const exercise = await saveExercise({ ...draft, name });
    if (draft.favourite !== state.favourites.has(exercise.id)) await setFavourite(exercise.id, draft.favourite);
    draft = null;
    go('#/exercises');
  },
};
