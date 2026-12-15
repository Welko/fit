/** Everything the app shows, loaded once after login. */
export const state = emptyState();

function emptyState() {
  return {
    user: null,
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

export const categoryById = id => state.categories.find(c => c.id === id);
export const exerciseById = id => state.exercises.find(e => e.id === id);
/** The key in URLs: the server id, or the phone's id while the server has not stored it yet. */
export const keyOf = training => training.id ?? training.clientId;
export const trainingByKey = key => state.trainings.find(t => String(t.id) === key || t.clientId === key);
export const planById = id => state.plans.find(p => p.id === id);
export const currentTraining = () => state.trainings.find(t => t.end === null);
export const visibleExercises = () => state.exercises.filter(e => !e.archived);
/** Admins edit every exercise; everyone else the ones they added (`mine`). */
export const canEdit = exercise => state.profile.isAdmin || !exercise?.id || Boolean(exercise.mine);
/** An exercise with this name already, ignoring case and spaces (other than `id`). */
export const sameName = (name, id = null) => state.exercises.find(e => e.id !== id && e.name.trim().toLowerCase() === name.trim().toLowerCase());
