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

/** Resolves with a PNG blob of `html`, laid out at phone width, with a "Made with Reps" line. */
export async function viewImage(html) {
  const html2canvas = await loadLibrary();
  const node = document.createElement('div');
  node.className = 'shot';
  node.innerHTML = `${html}<p class="shot-foot">Made with Reps</p>`;
  document.body.append(node);
  try {
    await document.fonts.ready;
    await Promise.all([...node.querySelectorAll('img')].map(img => (img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }))));
    node.querySelectorAll('img[loading]').forEach(img => img.removeAttribute('loading'));
    const canvas = await html2canvas(node, { scale: 3, useCORS: true, backgroundColor: null, logging: false, onclone: doc => doc.fonts.ready });
    return await new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not draw the image'))), 'image/png'));
  } finally {
    node.remove();
  }
}
