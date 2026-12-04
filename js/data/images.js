import { db, must } from '../supabase.js';

const BUCKET = 'exercise-images';
const SIZE = 256;
const urls = new Map();

export const imageUrl = path => urls.get(path);

export async function signImages(paths) {
  const missing = paths.filter(path => path && !urls.has(path));
  if (!missing.length) return;
  const signed = must(await db.storage.from(BUCKET).createSignedUrls(missing, 7 * 24 * 3600));
  for (const { path, signedUrl } of signed) if (signedUrl) urls.set(path, signedUrl);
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

/** Uses a new name for every upload, so old cached photos never show. */
export async function uploadImage(exerciseId, blob) {
  const path = `${exerciseId}/${Date.now()}.jpg`;
  must(await db.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' }));
  urls.set(path, URL.createObjectURL(blob));
  return path;
}
