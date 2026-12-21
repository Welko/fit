// A small help bubble above an element. Tapping it, or waiting a few seconds, closes it.
const SHOW_MS = 5000;
let open = null;

export function closeTip() {
  if (!open) return;
  clearTimeout(open.timer);
  open.el.remove();
  open = null;
}

/** Shows `html` above `anchor`, its tail pointing at it; one bubble at a time. */
export function showTip(anchor, html) {
  closeTip();
  const el = document.createElement('div');
  el.className = 'tip';
  el.setAttribute('role', 'status');
  el.innerHTML = html;
  document.body.append(el);
  // Placed on the page (not the screen), so it stays by its row while scrolling.
  const a = anchor.getBoundingClientRect();
  const right = Math.max(8, document.documentElement.clientWidth - (a.left + a.width / 2) - 21);
  el.style.right = `${right}px`;
  el.style.top = `${a.top + scrollY - el.offsetHeight - 10}px`;
  el.addEventListener('click', closeTip);
  open = { el, timer: setTimeout(closeTip, SHOW_MS) };
}

addEventListener('hashchange', closeTip);
