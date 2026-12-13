// Shared drawing for the shareable images (plans, trainings): always light, 1080 px wide.
import { categoryById } from '../data/state.js';
import { initials } from '../format.js';

export const S = 2; // drawn at 540 px and scaled ×2
export const W = 540;
export const PAD = 26;
export const C = { bg: '#f4f4f1', card: '#ffffff', ink: '#151617', mute: '#6b6d70', faint: '#9a9c9f', line: '#ecece8', note: '#3d3f42' };
export const BODY = 'Barlow, system-ui, sans-serif';
export const COND = '"Barlow Condensed", system-ui, sans-serif';

export function loadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous'; // keeps the canvas exportable
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Splits text into lines that fit `width`, keeping line breaks. */
export function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export function roundRect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export const loadFonts = () => Promise.all([`700 38px ${COND}`, `600 16px ${BODY}`, `400 14px ${BODY}`, `italic 400 13px ${BODY}`, `600 16px ${COND}`]
  .map(font => document.fonts.load(font).catch(() => {})));

/** A 54 px exercise thumbnail (photo, or initials on the category colour) with the category ring. */
export function drawThumb(ctx, img, exercise, tx, ty) {
  const category = categoryById(exercise.categoryId);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(tx, ty, 54, 54, 12);
  ctx.clip();
  if (img) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(tx, ty, 54, 54);
    ctx.drawImage(img, tx, ty, 54, 54);
  } else {
    ctx.fillStyle = category.color;
    ctx.fillRect(tx, ty, 54, 54);
    ctx.fillStyle = '#fff';
    ctx.font = `600 20px ${COND}`;
    ctx.textAlign = 'center';
    ctx.fillText(initials(exercise.name), tx + 27, ty + 34);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  ctx.strokeStyle = category.color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(tx + 1.25, ty + 1.25, 51.5, 51.5, 11);
  ctx.stroke();
}

/** Crops a drawing canvas to its first `height` (logical) pixels; resolves with a PNG blob. */
export function cropToPng(canvas, height) {
  const out = document.createElement('canvas');
  out.width = W * S;
  out.height = Math.ceil(height * S);
  out.getContext('2d').drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) => out.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not draw the image'))), 'image/png'));
}
