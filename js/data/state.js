/** Everything the app shows, loaded once after login. */
export const state = emptyState();

function emptyState() {
  return {
    user: null,
    profile: { isEditor: false, colourBlind: false },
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
export const trainingById = id => state.trainings.find(t => t.id === id);
export const planById = id => state.plans.find(p => p.id === id);
export const currentTraining = () => state.trainings.find(t => t.end === null);
export const visibleExercises = () => state.exercises.filter(e => !e.archived);

export const categoryColor = category => (state.profile.colourBlind ? category.colorCb : category.color);
