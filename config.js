// Public by design: the project URL and publishable key are safe to commit.
// Row Level Security in the database is what protects the data.
// NEVER put the secret / service_role key here.
window.REPS_CONFIG = {
  supabaseUrl: 'https://tpwvkixdxrsszkrtdnrw.supabase.co',
  supabaseKey: 'sb_publishable_jeZLYGlAocmvKA7D9awecg_JVJokwF7',
  // The Garmin watch app's OAuth client (listed in private.app_clients, 0021).
  watchClientId: 'WATCH_CLIENT_ID',
};
