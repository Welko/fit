const { supabaseUrl, supabaseKey } = window.REPS_CONFIG;

export const db = window.supabase.createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Unwraps a Supabase result, throwing its error. */
export function must({ data, error }) {
  if (error) throw error;
  return data;
}
