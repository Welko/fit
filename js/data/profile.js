import { db, must } from '../supabase.js';
import { state } from './state.js';
import { enqueue } from './queue.js';

export function setColourBlind(on) {
  state.profile.colourBlind = on;
  return enqueue(state.profile, async () => {
    must(await db.from('profiles').update({ colour_blind: on }).eq('id', state.user.id));
  });
}
