import { esc } from '../dom.js';

function openScrim(html, className = '') {
  const scrim = document.createElement('div');
  scrim.className = `scrim ${className}`;
  scrim.innerHTML = html;
  document.body.append(scrim);
  return scrim;
}

/** Resolves true when confirmed. */
export function confirmDialog({ title, text, ok, cancel = 'Cancel' }) {
  return new Promise(resolve => {
    const scrim = openScrim(`<div class="dlg" role="alertdialog" aria-label="${esc(title)}">
      <strong>${esc(title)}</strong>
      <p>${esc(text)}</p>
      <div class="row">
        <button class="btn" data-answer="no">${esc(cancel)}</button>
        <button class="btn ink" data-answer="yes">${esc(ok)}</button>
      </div>
    </div>`, 'center');
    scrim.addEventListener('click', ev => {
      const answer = ev.target.closest('[data-answer]')?.dataset.answer;
      if (!answer && ev.target !== scrim) return;
      scrim.remove();
      resolve(answer === 'yes');
    });
  });
}

/**
 * Bottom sheet. `onClick(event, close)` handles clicks inside it;
 * `onClose(value)` runs when it closes, with the value passed to close.
 */
export function openSheet(title, html, { onClick, onClose }) {
  const scrim = openScrim(`<div class="sheet" role="dialog" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${html}</div>`);
  const close = (value = null) => {
    scrim.remove();
    onClose(value);
  };
  scrim.addEventListener('click', ev => (ev.target === scrim ? close() : onClick(ev, close)));
}
