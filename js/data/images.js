import { db, must } from '../supabase.js';

export const BUCKET = 'exercise-images';
const SIZE = 256;
const SIGNED_FOR = 7 * 24 * 3600; // seconds
const KEY = 'reps.imageUrls';

// Signed URLs are kept between visits: the same URL each time, so the phone's
// copy (sw.js) is used, also offline. They are renewed a day before expiry.
const stored = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
})();
const urls = new Map(Object.entries(stored).map(([path, { url }]) => [path, url]));
const fresh = path => stored[path]?.until > Date.now() + 864e5;

export const imageUrl = path => urls.get(path);

/** Shows a photo kept on the phone under `key` (a storage path, or local:… before the upload). Returns the key. */
export function showLocalImage(key, bytes) {
  if (!urls.get(key)?.startsWith('blob:')) urls.set(key, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
  return key;
}

export async function signImages(paths) {
  const missing = paths.filter(path => path && !path.startsWith('local:') && !fresh(path) && !urls.get(path)?.startsWith('blob:'));
  if (!missing.length) return;
  const signed = must(await db.storage.from(BUCKET).createSignedUrls(missing, SIGNED_FOR));
  const until = Date.now() + SIGNED_FOR * 1000;
  for (const { path, signedUrl } of signed) {
    if (!signedUrl) continue;
    urls.set(path, signedUrl);
    stored[path] = { url: signedUrl, until };
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // storage full or blocked: URLs are simply signed again next time
  }
}

/** Centre-crops to a square and resizes to a 256 px JPEG blob. */
export function toThumbnail(file) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Could not read the photo'));
    const img = new Image();
    img.onerror = fail;
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
      URL.revokeObjectURL(img.src);
      canvas.toBlob(blob => (blob ? resolve(blob) : fail()), 'image/jpeg', 0.8);
    };
    img.src = URL.createObjectURL(file);
  });
}
