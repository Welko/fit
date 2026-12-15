// The list of sync issues: from Home (unresolved only) or Settings (all).
import { esc } from '../dom.js';
import { fmtDay, fmtTime } from '../format.js';
import { icon } from '../icons.js';
import { planById, state } from '../data/state.js';
import { issueLines, issueReason, setResolved, unresolved } from '../data/issues.js';
import { openSheet } from './dialog.js';
import { toastError } from './toast.js';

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

/** Opens the list; onClose runs after it closes (to update the screen below). */
export function openIssues({ all, onClose }) {
  const list = () => (all ? state.issues : unresolved());
  const body = () => `<p class="small mute intro">Changes that couldn’t be saved as they were, for example when two devices changed the same set. Add them by hand, then mark them resolved.</p>
    <div class="isslist">${list().map(card).join('') || `<p class="mute">${icon('check', 18)} Nothing left to resolve.</p>`}</div>`;
  openSheet('Unsaved changes', body(), {
    onClick() {},
    onClose,
  });
  const sheet = document.querySelector('.sheet:last-of-type');
  sheet.addEventListener('change', ev => {
    const box = ev.target.closest('[data-issue]');
    if (!box) return;
    const issue = state.issues.find(i => String(i.id) === box.dataset.issue);
    setResolved(issue, box.checked).catch(error => {
      issue.resolved = !box.checked;
      toastError(error);
    }).finally(() => {
      // Settings keeps resolved ones (short form); Home's list keeps them until it closes.
      if (all) sheet.querySelector('.isslist').outerHTML = `<div class="isslist">${list().map(card).join('')}</div>`;
    });
  });
}
