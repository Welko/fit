// Admin page (crown on Home, admins only): invite people and see how much of
// Supabase's free plan the app uses. Totals only, never anyone's own numbers.
import { db } from '../supabase.js';
import { esc } from '../dom.js';
import { state } from '../data/state.js';
import { backTo, refresh } from '../router.js';
import { topBar } from '../ui/parts.js';
import { logText } from '../data/diag.js';

// Free plan quotas (supabase.com/pricing).
const MB = 1024 ** 2;
const LIMITS = { database: 500 * MB, storage: 1024 * MB, users: 50_000 };
const USAGE_PAGE = 'https://supabase.com/dashboard/project/tpwvkixdxrsszkrtdnrw/settings/usage';

let usage = null; // from admin_usage(), once per visit
let failed = false;
let asked = false;
let invited = '';

export function enter() {
  asked = false;
  invited = '';
}

export function mount() {
  if (asked || !state.profile.isAdmin) return;
  asked = true;
  db.rpc('admin_usage').then(({ data, error }) => {
    usage = error ? null : data;
    failed = Boolean(error);
    refresh();
  }, () => { failed = true; refresh(); });
}

function size(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 10 * MB) return `${Math.round(bytes / MB)} MB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}
const count = n => Number(n).toLocaleString('en-GB');

function ring(share) {
  const r = 30, c = 2 * Math.PI * r, pct = share * 100;
  const label = pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  const tone = pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'good';
  return `<svg class="ring ${tone}" viewBox="0 0 76 76" width="76" height="76" aria-hidden="true">
    <circle class="track" cx="38" cy="38" r="${r}"/>
    <circle class="fill" cx="38" cy="38" r="${r}" stroke-dasharray="${Math.max(Math.min(share, 1) * c, 2)} ${c}" transform="rotate(-90 38 38)"/>
    <text x="38" y="43" text-anchor="middle">${esc(label)}</text></svg>`;
}

const quota = (name, used, limit, text) => `<section class="card quota" aria-label="${esc(name)}: ${esc(text)}">
  ${ring(used / limit)}<div class="name">${esc(name)}</div><div class="small mute">${esc(text)}</div></section>`;

function usageHtml() {
  if (failed) return '<p class="mute">Usage could not be loaded.</p>';
  if (!usage) return '<p class="mute">Loading usage…</p>';
  const month = new Date().toLocaleString('en-GB', { month: 'long' });
  return `<h2 class="sec2">Free plan · ${esc(month)}</h2>
    <div class="quotas">
      ${quota('Database', usage.database_bytes, LIMITS.database, `${size(usage.database_bytes)} of 500 MB`)}
      ${quota('File storage', usage.storage_bytes, LIMITS.storage, `${size(usage.storage_bytes)} of 1 GB`)}
      ${quota('Users', usage.users, LIMITS.users, `${count(usage.users)} of 50,000 a month`)}
      <a class="card quota more" href="${USAGE_PAGE}" target="_blank" rel="noopener">
        <div class="name">Data sent and function calls</div>
        <div class="small mute">Supabase only shows these in its dashboard.</div>
        <div class="small link">Open usage ›</div></a>
    </div>
    <h2 class="sec2">App use · last 30 days</h2>
    <section class="card stats">
      <div><b>${count(usage.active_users_30d)}</b><span>active users</span></div>
      <div><b>${count(usage.trainings_30d)}</b><span>trainings</span></div>
      <div><b>${count(usage.ai_calls_today)}</b><span>AI calls today</span></div>
    </section>`;
}

export function render() {
  if (!state.profile.isAdmin) return `${topBar('Admin', backTo('#/'))}<p class="mute">Only admins can open this page.</p>`;
  return `${topBar('Admin', backTo('#/'))}
    <form class="card invite">
      <div class="name">Invite someone</div>
      <div class="small mute">They get an email with a link to Reps and can then log in with their email.</div>
      <div class="inviterow">
        <input type="email" name="email" autocomplete="off" autocapitalize="off" placeholder="Email address" aria-label="Email address" required>
        <button class="btn ink">Send</button>
      </div>
      ${invited ? `<div class="small mute sent">✓ Invitation sent to ${esc(invited)}</div>` : ''}
    </form>
    ${usageHtml()}
    <details class="card synclogbox">
      <summary class="name">Connection log on this phone</summary>
      <div class="small mute">What the app did with the connection and the phone’s storage, newest last. Copy it when something went wrong.</div>
      <button class="btn" data-act="copyLog">Copy log</button>
      <pre class="synclog">${esc(logText())}</pre>
    </details>`;
}

export const actions = {
  copyLog(el) {
    navigator.clipboard.writeText(logText()).then(() => { el.textContent = 'Copied ✓'; }, () => { el.textContent = 'Select the text to copy it'; });
  },
};

export async function submit(form) {
  const email = form.email.value.trim();
  if (!email) return;
  const { data, error } = await db.functions.invoke('invite', { body: { email } });
  if (error) {
    // The function's own message (e.g. "already has an account") is in the response body.
    const body = await error.context?.json?.().catch(() => null);
    throw new Error(body?.error ?? error.message);
  }
  invited = data.invited;
  refresh();
}
