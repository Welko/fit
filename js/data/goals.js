// Weekly goals and the weight step, saved through the outbox (on the phone at
// once, on the server when it can be reached).
import { call, db } from '../supabase.js';
import { state } from './state.js';
import { defineKind, enqueue } from './outbox.js';

// { categoryId, sets } (sets null: no goal)
defineKind('goal.set', {
  apply(p) {
    if (p.sets) state.goals[p.categoryId] = p.sets;
    else delete state.goals[p.categoryId];
  },
  async send(p) {
    if (p.sets) await call(db.from('weekly_goals').upsert({ category_id: p.categoryId, sets: p.sets }, { onConflict: 'user_id,category_id' }));
    else await call(db.from('weekly_goals').delete().eq('category_id', p.categoryId));
  },
  describe: p => `weekly goal (${state.categories.find(c => c.id === p.categoryId)?.name ?? 'category'})`,
});

// { weightStep }
defineKind('profile.set', {
  apply(p) {
    state.profile.weightStep = p.weightStep;
  },
  async send(p) {
    await call(db.from('profiles').update({ weight_step: p.weightStep }).eq('id', state.user.id));
  },
  describe: () => 'weight step',
});

/** Sets (or, with null, removes) the weekly goal of a category. */
export function setGoal(categoryId, sets) {
  enqueue('goal.set', `goal:${categoryId}`, { categoryId, sets: sets || null });
}

export function setWeightStep(kg) {
  enqueue('profile.set', 'profile', { weightStep: kg });
}
