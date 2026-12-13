/** Everything the app shows, loaded once after login. */
export const state = emptyState();

function emptyState() {
  return {
    user: null,
    profile: { isEditor: false },
    categories: [],
    exercises: [],
    favourites: new Set(),
    plans: [], // own plans, by name
    goals: {}, // weekly goal in sets, by category id
    trainings: [], // not archived, newest first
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
/** Editors edit every exercise; everyone else the ones they added. */
export const canEdit = exercise => state.profile.isEditor || !exercise?.id || exercise.createdBy === state.user?.id;
/** An exercise with this name already, ignoring case and spaces (other than `id`). */
export const sameName = (name, id = null) => state.exercises.find(e => e.id !== id && e.name.trim().toLowerCase() === name.trim().toLowerCase());
