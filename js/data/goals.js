import { db, must } from '../supabase.js';
import { state } from './state.js';
import { saveLater } from './queue.js';

const keys = new Map(); // one save queue per category

/** Sets (or, with null, removes) the weekly goal of a category. */
export function setGoal(categoryId, sets) {
  if (sets) state.goals[categoryId] = sets;
  else delete state.goals[categoryId];
  if (!keys.has(categoryId)) keys.set(categoryId, {});
  saveLater(keys.get(categoryId), async () => {
    if (sets) must(await db.from('weekly_goals').upsert({ category_id: categoryId, sets }, { onConflict: 'user_id,category_id' }));
    else must(await db.from('weekly_goals').delete().eq('category_id', categoryId));
  });
}
