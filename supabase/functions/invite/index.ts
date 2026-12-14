// Sends a Reps invitation email. Only admins (profiles.is_admin) may call it.
//
// Inviting needs Supabase's service role key. It is read from this function's
// own environment (set by Supabase) and never leaves the server; the browser
// only sends the admin's normal login token. Deploy with JWT verification off:
// the function checks the token itself.
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? 'https://tpwvkixdxrsszkrtdnrw.supabase.co';
const PUBLISHABLE_KEY = Deno.env.get('REPS_PUBLISHABLE_KEY') ?? 'sb_publishable_jeZLYGlAocmvKA7D9awecg_JVJokwF7';
const SITE = Deno.env.get('REPS_SITE_URL') ?? 'https://welko.github.io/fit/';
const PER_DAY = 10; // invitations per day, against typos and loops

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, apikey, x-client-info',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** The token's claims (handle checks the token with getUser first). */
function claims(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4)));
  } catch {
    return {};
  }
}

const sent: number[] = []; // per worker; a soft limit only

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);

  const token = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply({ error: 'Log in first.' }, 401);
  const asUser = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: who, error: authError } = await asUser.auth.getUser(token);
  if (authError || !who.user) return reply({ error: 'Log in first.' }, 401);
  if (claims(token).client_id) return reply({ error: 'AI apps cannot send invitations.' }, 403);
  const { data: profile } = await asUser.from('profiles').select('is_admin').eq('id', who.user.id).maybeSingle();
  if (!profile?.is_admin) return reply({ error: 'Only admins can invite.' }, 403);

  let email = '';
  try {
    email = String((await req.json()).email ?? '').trim().toLowerCase();
  } catch { /* empty */ }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return reply({ error: 'That is not an email address.' }, 400);

  const now = Date.now();
  while (sent.length && sent[0] < now - 86_400_000) sent.shift();
  if (sent.length >= PER_DAY) return reply({ error: `At most ${PER_DAY} invitations a day.` }, 429);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return reply({ error: 'The server is not set up to send invitations.' }, 500);
  const admin = createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: SITE });
  if (error) {
    if (/already been registered|already registered|exists/i.test(error.message)) return reply({ error: `${email} already has an account.` }, 409);
    console.error('invite failed', error.status, error.message);
    return reply({ error: 'The email could not be sent. Check the email settings in Supabase.' }, 502);
  }
  sent.push(now);
  return reply({ invited: email });
}

Deno.serve(handle);
