// Consent page (oauth.html) for the Reps MCP server and the Garmin watch app.
// An AI app or the watch (through Garmin Connect on the phone) sends the user
// here through Supabase Auth's OAuth 2.1 server with ?authorization_id=…;
// after Allow or Deny, Supabase gives the URL to return to.
import { db } from './supabase.js';
import { esc } from './dom.js';
import * as login from './views/login.js';

const app = document.getElementById('app');
const authorizationId = new URLSearchParams(location.search).get('authorization_id');
let ready = false; // the stored session has been read
let session = null;
let details = null; // { client, redirect_uri, scope, user }
let status = { text: '', error: false };
let busy = false;

const host = url => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const isWatch = () => (details.client?.id ?? details.client?.client_id) === window.REPS_CONFIG.watchClientId;

function consent() {
  const watch = isWatch();
  const name = watch ? 'Reps on your Garmin watch' : details.client?.name || 'An app';
  const can = watch
    ? `<li>read your plans, exercises and trainings</li>
        <li>log trainings from your watch</li>`
    : `<li>read your trainings, plans and weekly goals</li>
        <li>log, change and archive trainings</li>
        <li>create, change and delete plans</li>`;
  return `<div class="login consent">
    <h1>Reps</h1>
    <p class="mute">${watch ? 'Connect your watch' : 'Connect an AI app'}</p>
    <section class="card">
      <p class="ask"><strong>${esc(name)}</strong> wants to use your Reps account.</p>
      <p class="small mute">It will be able to:</p>
      <ul>
        ${can}
      </ul>
      <p class="small mute">It cannot see anyone else's trainings. You can disconnect it in Settings.</p>
      ${watch ? '' : `<p class="small mute">Returns to ${esc(host(details.redirect_uri))}</p>`}
    </section>
    <div class="choice">
      <button class="btn" data-act="deny"${busy ? ' disabled' : ''}>Deny</button>
      <button class="btn ink" data-act="approve"${busy ? ' disabled' : ''}>Allow</button>
    </div>
    <div class="card account">
      <span class="who"><span class="small mute">Logged in as</span><br>${esc(session.user.email)}</span>
      <button class="btn" data-act="logOut">Log out</button>
    </div>
    <p class="message${status.error ? ' error' : ''}" role="status">${esc(status.text)}</p>
  </div>`;
}

function message(text, error = false) {
  return `<div class="login consent"><h1>Reps</h1>
    <p class="message${error ? ' error' : ''}" role="status">${esc(text)}</p></div>`;
}

function draw() {
  if (!ready) app.innerHTML = message('Loading…');
  else if (!authorizationId) app.innerHTML = message('This page is opened by an AI app or your watch when you connect it to Reps.', true);
  else if (!session) app.innerHTML = login.render(null, 'Log in to connect an AI app or your watch.');
  else if (!details) app.innerHTML = message(status.text || 'Loading…', status.error);
  else app.innerHTML = consent();
}
login.onRefresh(draw);

async function loadDetails() {
  details = null;
  status = { text: '', error: false };
  draw();
  const { data, error } = await db.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error) {
    status = { text: `Could not open this request: ${error.message}`, error: true };
    return draw();
  }
  // Already allowed before: Supabase only gives the URL to return to.
  if (!data.authorization_id && data.redirect_url) return location.assign(data.redirect_url);
  details = data;
  draw();
}

async function decide(approve) {
  busy = true;
  status = { text: approve ? 'Connecting…' : 'Cancelling…', error: false };
  draw();
  const call = approve ? db.auth.oauth.approveAuthorization : db.auth.oauth.denyAuthorization;
  const { data, error } = await call(authorizationId, { skipBrowserRedirect: true });
  busy = false;
  if (error) {
    status = { text: error.message, error: true };
    return draw();
  }
  status = { text: approve ? 'Connected. Returning…' : 'Returning…', error: false };
  draw();
  location.assign(data.redirect_url);
}

const actions = {
  approve: () => decide(true),
  deny: () => decide(false),
  logOut: () => db.auth.signOut({ scope: 'local' }),
  ...login.actions,
};

app.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el, ev);
});
app.addEventListener('submit', ev => {
  ev.preventDefault();
  login.submit(ev.target);
});

db.auth.onAuthStateChange((event, next) => {
  const before = ready ? session?.user?.id : undefined;
  ready = true;
  session = next;
  if (!session) return draw();
  // Supabase calls back while holding its lock: load outside the callback.
  if (session.user.id !== before && authorizationId) setTimeout(loadDetails);
  else draw();
});
draw();
