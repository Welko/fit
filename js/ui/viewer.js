// Full-screen image viewer with pinch-zoom and pan. Only the × closes it,
// so zooming can never close it by accident.
import { esc } from '../dom.js';
import { icon } from '../icons.js';

const MAX_SCALE = 5;

export function openViewer(src, name = '') {
  const root = document.createElement('div');
  root.className = 'viewer';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', name || 'Image');
  root.innerHTML = `<img src="${esc(src)}" alt="${esc(name)}" draggable="false">
    <button class="vclose" aria-label="Close">${icon('x', 26)}</button>`;
  document.body.append(root);
  document.documentElement.classList.add('noscroll');

  const img = root.querySelector('img');
  let scale = 1, x = 0, y = 0;
  const pointers = new Map();
  let start = null; // gesture start: { scale, x, y, dist, mid }
  let lastTap = 0;

  const clamp = () => {
    scale = Math.min(MAX_SCALE, Math.max(1, scale));
    // Keep the image covering the centre: limit the pan to the overflow.
    const maxX = (img.clientWidth * (scale - 1)) / 2;
    const maxY = (img.clientHeight * (scale - 1)) / 2;
    x = Math.min(maxX, Math.max(-maxX, x));
    y = Math.min(maxY, Math.max(-maxY, y));
  };
  const apply = () => {
    clamp();
    img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const points = () => [...pointers.values()];
  const snapshot = () => {
    const [a, b] = points();
    start = { scale, x, y, a: { ...a }, dist: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, mid: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a };
  };

  root.addEventListener('pointerdown', ev => {
    if (ev.target.closest('.vclose')) return;
    root.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    snapshot();
    if (pointers.size === 1) {
      const now = Date.now();
      if (now - lastTap < 300) { // double tap: zoom in, or back out
        scale = scale > 1 ? 1 : 2.5;
        if (scale === 1) x = y = 0;
        img.style.transition = 'transform .2s';
        apply();
        setTimeout(() => { img.style.transition = ''; }, 200);
        lastTap = 0;
      } else {
        lastTap = now;
      }
    }
  });
  root.addEventListener('pointermove', ev => {
    if (!pointers.has(ev.pointerId)) return;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const [a, b] = points();
    if (b && start.dist) {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      scale = start.scale * (Math.hypot(a.x - b.x, a.y - b.y) / start.dist);
      x = start.x + (mid.x - start.mid.x);
      y = start.y + (mid.y - start.mid.y);
    } else if (!b && scale > 1) {
      x = start.x + (a.x - start.a.x);
      y = start.y + (a.y - start.a.y);
    }
    apply();
  });
  const up = ev => {
    pointers.delete(ev.pointerId);
    if (pointers.size) snapshot();
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  // Safari's own pinch gesture would zoom the page instead.
  const noGesture = ev => ev.preventDefault();
  root.addEventListener('gesturestart', noGesture);
  root.addEventListener('gesturechange', noGesture);

  const close = () => {
    root.remove();
    document.documentElement.classList.remove('noscroll');
    document.removeEventListener('keydown', onKey);
  };
  const onKey = ev => { if (ev.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('.vclose').addEventListener('click', close);
}

// Any exercise thumbnail with a photo opens the viewer, except in exercise
// grids, where tapping a tile picks or opens that exercise, and on the
// training screen, where it offers to change the exercise.
document.addEventListener('click', ev => {
  const th = ev.target.closest('.th[data-full]');
  if (!th || th.closest('.pick a, .pick button, [data-act="swap"]')) return;
  ev.preventDefault();
  ev.stopPropagation();
  openViewer(th.dataset.full, th.dataset.name);
}, true);
