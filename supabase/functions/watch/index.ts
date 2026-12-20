// Connects a watch (Garmin app, or the Apple Watch page) to a Reps account, without a password on the watch:
//  1. { action: 'start', name }  → { id, code, expires_in }: the watch shows the code.
//  2. In Reps on the phone (Settings → Smart watches → Add Apple Watch / Add Garmin)
//     the user types the code and taps Connect (watch_pair_answer, 0021).
//  3. { action: 'poll', id } every few seconds → { status: 'waiting' | 'denied' |
//     'expired' } or, once allowed, { status: 'allowed', access_token, refresh_token,
//     expires_in }: a normal login of that user (its own session, like another
//     phone), which the watch keeps and refreshes with Supabase Auth as usual.
// The pairing id is known only to the watch that asked. The service role key is
// read from this function's environment (set by Supabase) and never leaves the
// server. Deploy with JWT verification off: the watch has no login yet.
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? 'https://tpwvkixdxrsszkrtdnrw.supabase.co';
const PUBLISHABLE_KEY = Deno.env.get('REPS_PUBLISHABLE_KEY') ?? 'sb_publishable_jeZLYGlAocmvKA7D9awecg_JVJokwF7';
const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

// The Apple Watch page (watch.html) calls this from the browser, so it needs CORS.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** The token's claims (it was just made by Supabase Auth). */
function claims(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4)));
  } catch {
    return {};
  }
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return reply({ error: 'The server is not set up for watches.' }, 500);
  const admin = createClient(SUPABASE_URL, serviceKey, { auth: NO_SESSION });

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch { /* empty */ }

  if (body.action === 'start') {
    const { data, error } = await admin.rpc('watch_pair_start', { p_name: String(body.name ?? '').slice(0, 60) });
    if (error) return reply({ error: error.message }, 429);
    return reply(data);
  }

  if (body.action === 'poll') {
    const id = String(body.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ status: 'expired' });
    const { data: pairing, error } = await admin.rpc('watch_pair_status', { p_id: id });
    if (error) return reply({ error: error.message }, 500);
    if (pairing.status !== 'allowed') return reply({ status: pairing.status === 'done' ? 'expired' : pairing.status });

    // Allowed: a login of that user for the watch (a one-time link, used here at once; no email is sent).
    const { data: user, error: userError } = await admin.auth.admin.getUserById(pairing.user_id);
    if (userError || !user.user?.email) return reply({ error: 'The account was not found.' }, 500);
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: user.user.email });
    if (linkError || !link.properties?.hashed_token) {
      console.error('watch: link failed', linkError?.message);
      return reply({ error: 'The login could not be made. Try again.' }, 502);
    }
    const asWatch = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: NO_SESSION });
    const { data: login, error: loginError } = await asWatch.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
    if (loginError || !login.session) {
      console.error('watch: login failed', loginError?.message);
      return reply({ error: 'The login could not be made. Try again.' }, 502);
    }
    const session = login.session;
    const { error: doneError } = await admin.rpc('watch_pair_done', { p_id: id, p_session: claims(session.access_token).session_id ?? null });
    if (doneError) return reply({ status: 'expired' }); // taken by another request meanwhile
    return reply({
      status: 'allowed',
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
    });
  }

  return reply({ error: 'Unknown action.' }, 400);
}

Deno.serve(handle);
