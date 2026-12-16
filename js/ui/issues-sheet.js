// The list of sync issues: from Home (unresolved only) or Settings (all).
import { esc } from '../dom.js';
import { fmtDay, fmtTime } from '../format.js';
import { icon } from '../icons.js';
import { planById, state } from '../data/state.js';
import { issueLines, issueReason, setResolved, unresolved } from '../data/issues.js';
import { describe, discardFailed, failed, retryFailed } from '../data/outbox.js';
import { refreshFromServer } from '../data/load.js';
import { offStatus, onStatus } from '../data/net.js';
import { openSheet } from './dialog.js';

function planName(issue) {
  const t = state.trainings.find(x => x.clientId === issue.trainingId);
  return t ? planById(t.planId)?.name ?? '' : '';
}

function card(issue) {
  const when = issue.start ?? issue.created;
  const day = `${fmtDay(when)} · ${fmtTime(when)}`;
  const { lines, summary } = issueLines(issue);
  const box = `<label class="res"><input type="checkbox" data-issue="${issue.id}"${issue.resolved ? ' checked' : ''}> Resolved</label>`;
  if (issue.resolved) {
    return `<div class="iss done"><div class="h"><span class="name">${esc(day)}</span><span class="mute small">${esc(summary)}</span></div>${box}</div>`;
  }
  return `<div class="iss"><div class="h"><span class="name">${esc(day)}</span><span class="mute small">${esc(planName(issue))}</span></div>
    <div class="mute small why">${esc(issueReason(issue))}</div>
    ${lines.length ? `<div class="rows">${lines.map(([what, value]) => `<div><span>${esc(what)}</span><span class="num">${esc(value)}</span></div>`).join('')}</div>` : ''}
    ${box}</div>`;
}

/** A change this phone could not save (refused): try again, or let it go. */
const failedCard = op => `<div class="iss"><div class="h"><span class="name">Not saved: ${esc(describe(op))}</span></div>
  <div class="mute small why">This change couldn’t be saved. Try again, or discard it.</div>
  <div class="row"><button class="btn" data-retry="${op.seq}">Try again</button><button class="btn" data-discard="${op.seq}">Discard</button></div></div>`;

/** Opens the list; onClose runs after it closes (to update the screen below). */
export function openIssues({ all, onClose }) {
  const list = () => (all ? state.issues : unresolved());
  const items = () => failed().map(failedCard).join('') + list().map(card).join('');
  const empty = `<p class="mute">${icon('check', 18)} Nothing left to resolve.</p>`;
  const redraw = () => {
    const box = sheet.querySelector('.isslist');
    if (box) box.outerHTML = `<div class="isslist">${items() || empty}</div>`;
  };
  // A change tried again may be refused again (or saved): the list follows while open.
  const onNet = () => redraw();
  onStatus(onNet);
  const body = () => `<p class="small mute intro">Changes that couldn’t be saved as they were, for example when two devices changed the same set. Add them by hand, then mark them resolved.</p>
    <div class="isslist">${items() || `<p class="mute">${icon('check', 18)} Nothing left to resolve.</p>`}</div>`;
  openSheet('Unsaved changes', body(), {
    onClick(ev) {
      const retry = ev.target.closest('[data-retry]');
      const discard = ev.target.closest('[data-discard]');
      const op = failed().find(o => String(o.seq) === (retry ?? discard)?.dataset[retry ? 'retry' : 'discard']);
      if (!op) return;
      if (retry) retryFailed(op);
      else {
        discardFailed(op);
        refreshFromServer().catch(() => {}); // what the account has, without the discarded change
      }
      redraw();
    },
    onClose(value) {
      offStatus(onNet);
      onClose(value);
    },
  });
  const sheet = document.querySelector('.sheet:last-of-type');
  sheet.addEventListener('change', ev => {
    const box = ev.target.closest('[data-issue]');
    if (!box) return;
    const issue = state.issues.find(i => String(i.id) === box.dataset.issue);
    setResolved(issue, box.checked);
    // Settings keeps resolved ones (short form); Home's list keeps them until it closes.
    if (all) sheet.querySelector('.isslist').outerHTML = `<div class="isslist">${items()}</div>`;
  });
}
