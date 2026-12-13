import { db } from '../supabase.js';
import { $, esc } from '../dom.js';

// Log in with a 6-digit email code. Magic links would open in the browser,
// which on iPhone does not share storage with the home-screen app.
let step = 'email';
let email = '';
let message = { text: '', error: false };
let refresh = () => {};

/** Called to draw the screen again (the router in the app; the consent page in oauth.html). */
export function onRefresh(fn) {
  refresh = fn;
}

function show(text, error = false) {
  message = { text, error };
  refresh();
}

const emailForm = () => `<form data-step="email">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" value="${esc(email)}">
  <button class="btn ink" type="submit">Send code</button>
</form>`;

const codeForm = () => `<form data-step="code">
  <p class="mute">We sent a code to <strong>${esc(email)}</strong>.</p>
  <label for="code">Code from the email</label>
  <input id="code" name="code" class="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" required placeholder="123456">
  <button class="btn ink" type="submit">Log in</button>
  <button class="link" type="button" data-act="back">Use a different email</button>
</form>`;

export function render(param, tagline = 'Your training log.') {
  return `<div class="login">
    <h1>Reps</h1>
    <p class="mute">${esc(tagline)}</p>
    ${step === 'email' ? emailForm() : codeForm()}
    <p class="message${message.error ? ' error' : ''}" role="status">${esc(message.text)}</p>
  </div>`;
}

export async function submit(form) {
  if (form.dataset.step === 'email') await sendCode(form.email.value);
  else await verify(form.code.value);
}

async function sendCode(address) {
  email = address.trim().toLowerCase();
  show('Sending code…');
  // Only invited users can log in.
  const { error } = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) return show(error.message, true);
  step = 'code';
  show('');
  $('#code')?.focus();
}

async function verify(code) {
  show('Checking code…');
  const { error } = await db.auth.verifyOtp({ email, token: code.replace(/\D/g, ''), type: 'email' });
  if (error) return show(error.message, true);
  step = 'email';
  message = { text: '', error: false };
  // main.js loads the app on the auth state change.
}

export const actions = {
  back() {
    step = 'email';
    show('');
  },
};
