/** Notes (textarea.grow) are as tall as their text. */
export function fit(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

export const fitAll = root => root.querySelectorAll('textarea.grow').forEach(fit);
