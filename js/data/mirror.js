// A copy of what the app shows, kept on the phone, so it opens at once and
// without a connection, with everything as it was last seen (changes still on
// their way included). Written a moment after every change and every load.
import { state } from './state.js';
import { getCache, putCache } from './local.js';
import { log } from './diag.js';

const DELAY_MS = 700;
let timer = null;

const keyOf = userId => `mirror:${userId}`;

export function saveMirrorSoon() {
  clearTimeout(timer);
  timer = setTimeout(saveMirror, DELAY_MS);
}

export async function saveMirror() {
  clearTimeout(timer);
  timer = null;
  if (!state.user || !state.loaded) return;
  const copy = {
    v: 1,
    savedAt: Date.now(),
    profile: state.profile,
    categories: state.categories,
    exercises: state.exercises,
    favourites: [...state.favourites],
    plans: state.plans,
    goals: state.goals,
    issues: state.issues,
    trainings: state.trainings,
  };
  try {
    await putCache(keyOf(state.user.id), copy); // stored as a structured copy: later changes do not touch it
  } catch (error) {
    log('idb', `mirror write: ${error.message}`);
  }
}

/** Log out: no copy of this user's data stays on the phone. */
export async function forgetMirror(userId) {
  clearTimeout(timer);
  timer = null;
  await putCache(keyOf(userId), null).catch(error => log('idb', `mirror forget: ${error.message}`));
}

/** The copy for this user, or null. */
export async function readMirror(userId) {
  try {
    const copy = await getCache(keyOf(userId));
    return copy?.v === 1 ? copy : null;
  } catch (error) {
    log('idb', `mirror read: ${error.message}`);
    return null;
  }
}

// Before the phone suspends or closes the app: write now.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && timer) saveMirror();
});
addEventListener('pagehide', () => {
  if (timer) saveMirror();
});
