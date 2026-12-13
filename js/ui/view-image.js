// A picture of part of a page, exactly as the app shows it (always light), for sharing.
// html2canvas is loaded only when needed; sw.js keeps a copy for offline use.
const LIB = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
let loading = null;

function loadLibrary() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = LIB;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve(window.html2canvas);
    script.onerror = () => { loading = null; reject(new Error('Could not load the image maker. Check the connection.')); };
    document.head.append(script);
  });
  return loading;
}

/** Resolves with `promise`, or with `fallback` after `ms` (never hangs). */
const within = (promise, ms, fallback) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(fallback), ms))]);

const loaded = img => (img.complete ? null : new Promise(resolve => { img.onload = img.onerror = resolve; }));

/** Resolves with a PNG blob of `html`, laid out at phone width, with a "Made with Reps" line. */
export async function viewImage(html) {
  const html2canvas = await loadLibrary();
  const node = document.createElement('div');
  node.className = 'shot';
  // Off screen, lazy images would never load (Safari), so load them all now.
  node.innerHTML = `${html}<p class="shot-foot">Made with Reps</p>`.replaceAll(' loading="lazy"', '');
  document.body.append(node);
  try {
    await within(Promise.all([document.fonts.ready, ...[...node.querySelectorAll('img')].map(loaded)]), 5000);
    const canvas = await within(html2canvas(node, {
      scale: 3, useCORS: true, backgroundColor: null, logging: false, imageTimeout: 5000,
      onclone: doc => within(doc.fonts.ready, 3000),
    }), 20000, null);
    if (!canvas) throw new Error('Making the picture took too long. Try again.');
    return await new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not draw the image'))), 'image/png'));
  } finally {
    node.remove();
  }
}
