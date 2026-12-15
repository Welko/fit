// Live updates: the server tells the app when one of its trainings changed
// (its revision went up), e.g. a set logged on the watch. Only the training
// row is sent (Realtime, 0019); the app then reloads that training itself.
import { db, must } from '../supabase.js';
import { revised } from './sync.js';

let channel = null;

/** Starts listening for changes to this user's trainings. */
export function listen(userId) {
  stop();
  channel = db.channel(`trainings-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trainings', filter: `user_id=eq.${userId}` },
      ({ new: row }) => {
        if (row?.client_id) revised(row.client_id, row.revision ?? 0, row);
      })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') checkRunning(); // catch up on what happened while not listening
    });
}

export function stop() {
  if (channel) db.removeChannel(channel);
  channel = null;
}

/** Asks for the revision of the training in progress (also one started on the watch). */
export async function checkRunning() {
  try {
    const rows = must(await db.from('trainings').select('client_id, revision').is('ended_at', null).eq('archived', false));
    for (const row of rows) revised(row.client_id, row.revision, { ended_at: null });
  } catch (error) {
    console.warn(error); // offline: the next check catches up
  }
}
