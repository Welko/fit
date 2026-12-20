import { esc } from '../dom.js';

let timer;

/** A message at the top for 5 s: red for a problem, `{ ok: true }` for good news (dark, not red). */
export function toast(message, { ok = false } = {}) {
  document.querySelector('.toast')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="toast${ok ? ' ok' : ''}" role="${ok ? 'status' : 'alert'}">${esc(message)}</div>`);
  clearTimeout(timer);
  timer = setTimeout(() => document.querySelector('.toast')?.remove(), 5000);
}

export function toastError(error) {
  console.error(error);
  const offline = error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
  toast(offline ? 'No connection. The last change was not saved.' : `Something went wrong: ${error?.message ?? error}`);
}
