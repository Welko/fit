const { supabaseUrl, supabaseKey } = window.REPS_CONFIG;

// A weak connection can leave a request hanging for minutes, and a hung sync
// blocks every later one. Every request gives up after this long instead.
const TIMEOUT_MS = 15_000;

function fetchWithTimeout(input, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('Network request timed out')), TIMEOUT_MS);
  const outer = init.signal;
  if (outer?.aborted) ctrl.abort(outer.reason);
  else outer?.addEventListener('abort', () => ctrl.abort(outer.reason), { once: true });
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

export const db = window.supabase.createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: { fetch: fetchWithTimeout },
});

/** Unwraps a Supabase result, throwing its error. */
export function must({ data, error }) {
  if (error) throw error;
  return data;
}
