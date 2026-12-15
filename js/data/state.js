/** Everything the app shows, loaded once after login. */
export const state = emptyState();

function emptyState() {
  return {
    user: null,
    loaded: false, // data on screen (from the phone or the server)
    authPending: false, // opened from the phone before the login check (it needs the server once the token ran out)
    sessionLost: false, // logged out without asking (e.g. the login expired): the app goes on, sending waits
    relogin: false, // showing the login screen over the app, after sessionLost
    profile: { isAdmin: false, weightStep: 1.25 },
    categories: [],
    exercises: [],
    favourites: new Set(),
    plans: [], // own plans, by name
    goals: {}, // weekly goal in sets, by category id
    trainings: [], // not archived, newest first
    issues: [], // sync issues (0019): changes the server kept aside, newest first
  };
}

export const resetState = () => Object.assign(state, emptyState());

// Things made without a connection have a temporary id until the server makes
// the real one (outbox.js); a screen opened with the old id still finds them.
let realId = id => id;
export const setIdResolver = fn => { realId = fn; };
const byId = (list, id) => list.find(x => x.id === id) ?? (id < 0 ? list.find(x => x.id === realId(id)) : undefined);

export const categoryById = id => state.categories.find(c => c.id === id);
export const exerciseById = id => byId(state.exercises, id);
/** The key in URLs: the server id, or the phone's id while the server has not stored it yet. */
export const keyOf = training => training.id ?? training.clientId;
export const trainingByKey = key => state.trainings.find(t => String(t.id) === key || t.clientId === key);
export const planById = id => (id == null ? undefined : byId(state.plans, id));
export const currentTraining = () => state.trainings.find(t => t.end === null);
export const visibleExercises = () => state.exercises.filter(e => !e.archived);
/** Admins edit every exercise; everyone else the ones they added (`mine`). */
export const canEdit = exercise => state.profile.isAdmin || !exercise?.id || Boolean(exercise.mine);
/** An exercise with this name already, ignoring case and spaces (other than `id`). */
export const sameName = (name, id = null) => state.exercises.find(e => e.id !== id && e.name.trim().toLowerCase() === name.trim().toLowerCase());
