// Setup check page: email code login, then read profile + categories.
const { supabaseUrl, supabaseKey } = window.REPS_CONFIG;
const db = window.supabase.createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const $ = (id) => document.getElementById(id);
const views = ['loading', 'email-form', 'code-form', 'signed-in'];
function show(view) { views.forEach((v) => { $(v).hidden = v !== view; }); }
function say(text, isError = false) { $('message').textContent = text || ''; $('message').className = isError ? 'error' : ''; }
async function busy(form, fn) {
  const buttons = form.querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  try { await fn(); } finally { buttons.forEach((b) => { b.disabled = false; }); }
}

let pendingEmail = '';

$('email-form').addEventListener('submit', (e) => {
  e.preventDefault();
  busy(e.target, async () => {
    const email = $('email').value.trim().toLowerCase();
    say('Sending code…');
    // shouldCreateUser: false. Only invited users can log in.
    const { error } = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) { say(error.message, true); return; }
    pendingEmail = email;
    $('code-email').textContent = email;
    $('code').value = '';
    say('');
    show('code-form');
    $('code').focus();
  });
});

$('code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  busy(e.target, async () => {
    say('Checking code…');
    const token = $('code').value.replace(/\D/g, '');
    const { error } = await db.auth.verifyOtp({ email: pendingEmail, token, type: 'email' });
    if (error) { say(error.message, true); return; }
    say('');
    // onAuthStateChange renders the signed-in view.
  });
});

$('back').addEventListener('click', () => { say(''); show('email-form'); });

$('logout').addEventListener('click', async () => {
  await db.auth.signOut({ scope: 'local' }); // only this device
  say('Logged out.');
});

async function renderSignedIn(user) {
  $('who').textContent = user.email;
  $('editor').textContent = '…';
  $('categories').replaceChildren();
  show('signed-in');

  const [profile, cats] = await Promise.all([
    db.from('profiles').select('is_editor, colour_blind').eq('id', user.id).maybeSingle(),
    db.from('categories').select('id, name, color, color_cb, sort').order('sort'),
  ]);

  if (profile.error) say('Profile: ' + profile.error.message, true);
  $('editor').textContent = profile.data ? (profile.data.is_editor ? 'yes' : 'no') : 'no profile row';

  if (cats.error) { say('Categories: ' + cats.error.message, true); return; }
  const cb = profile.data?.colour_blind;
  $('categories').replaceChildren(...cats.data.map((c) => {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = cb ? c.color_cb : c.color;
    li.append(sw, c.name);
    return li;
  }));
}

let renderedFor = null;
db.auth.onAuthStateChange((event, session) => {
  // Defer: don't call other supabase methods inside this callback directly.
  setTimeout(() => {
    if (session?.user) {
      if (renderedFor === session.user.id) return; // already shown
      renderedFor = session.user.id;
      renderSignedIn(session.user);
    } else {
      renderedFor = null;
      show('email-form');
    }
  }, 0);
});
