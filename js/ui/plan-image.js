// A training plan drawn as a PNG, for sharing in chats. Always light, 1080 px wide.
import { categoryById, exerciseById } from '../data/state.js';
import { fmtRange, fmtTarget } from '../data/plans.js';
import { imageUrl } from '../data/images.js';
import { initials } from '../format.js';

const S = 2; // drawn at 540 px and scaled ×2
const W = 540;
const PAD = 26;
const C = { bg: '#f4f4f1', card: '#ffffff', ink: '#151617', mute: '#6b6d70', faint: '#9a9c9f', line: '#ecece8', note: '#3d3f42' };
const BODY = 'Barlow, system-ui, sans-serif';
const COND = '"Barlow Condensed", system-ui, sans-serif';

function loadImage(src) {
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
function wrap(ctx, text, width) {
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

function roundRect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Resolves with a PNG blob of the plan. */
export async function planImage(plan) {
  await Promise.all([`700 38px ${COND}`, `600 16px ${BODY}`, `400 14px ${BODY}`, `italic 400 13px ${BODY}`]
    .map(font => document.fonts.load(font).catch(() => {})));
  const items = plan.items.map(item => ({ item, exercise: exerciseById(item.exerciseId) })).filter(r => r.exercise);
  const images = await Promise.all(items.map(r => loadImage(imageUrl(r.exercise.imagePath))));

  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = 6000 * S; // cropped at the end
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, 6000);
  ctx.textBaseline = 'alphabetic';

  // Header: icon, name, counts
  let y = 28;
  roundRect(ctx, PAD, y, 64, 64, 16, plan.color);
  ctx.fillStyle = '#fff';
  ctx.font = `700 30px ${COND}`;
  ctx.textAlign = 'center';
  ctx.fillText(plan.abbr, PAD + 32, y + 43);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.ink;
  ctx.font = `700 38px ${COND}`;
  ctx.fillText(plan.name, PAD + 80, y + 34, W - PAD * 2 - 80);
  const setsMin = plan.items.reduce((sum, i) => sum + (i.sets ?? 0), 0);
  const setsMax = plan.items.reduce((sum, i) => sum + (i.setsMax ?? i.sets ?? 0), 0);
  const sets = setsMin ? fmtRange(setsMin, setsMax) : '';
  ctx.fillStyle = C.mute;
  ctx.font = `400 15px ${BODY}`;
  ctx.fillText([`${items.length} exercise${items.length === 1 ? '' : 's'}`, sets ? `${sets} sets` : ''].filter(Boolean).join(' · '), PAD + 80, y + 58);
  y += 64 + 16;

  // Plan note
  if (plan.note?.trim()) {
    ctx.font = `400 14px ${BODY}`;
    const lines = wrap(ctx, plan.note.trim(), W - PAD * 2 - 28);
    const h = lines.length * 20 + 22;
    roundRect(ctx, PAD, y, W - PAD * 2, h, 14, C.card);
    ctx.fillStyle = C.note;
    lines.forEach((line, i) => ctx.fillText(line, PAD + 14, y + 26 + i * 20));
    y += h + 14;
  }

  // Exercises, measured first so the white card can be drawn behind them
  const textX = PAD + 14 + 30 + 54 + 12;
  const textW = W - PAD - 14 - textX;
  const rows = items.map(({ item, exercise }) => {
    ctx.font = `600 16px ${BODY}`;
    const name = wrap(ctx, exercise.name, textW);
    ctx.font = `italic 400 13px ${BODY}`;
    const note = item.note?.trim() ? wrap(ctx, item.note.trim(), textW) : [];
    const textH = name.length * 20 + 20 + note.length * 17;
    return { item, exercise, name, note, h: Math.max(54, textH) + 20 };
  });
  const listH = rows.reduce((sum, r) => sum + r.h, 0) + 8;
  roundRect(ctx, PAD, y, W - PAD * 2, listH, 18, C.card);
  let ry = y + 4;
  rows.forEach((row, k) => {
    const { item, exercise, name, note, h } = row;
    const category = categoryById(exercise.categoryId);
    if (k) {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD + 14, ry, W - PAD * 2 - 28, 1);
    }
    const mid = ry + h / 2;
    ctx.fillStyle = C.faint;
    ctx.font = `600 18px ${COND}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(k + 1), PAD + 14 + 9, mid + 6);
    ctx.textAlign = 'left';

    // Thumbnail with the category ring
    const tx = PAD + 14 + 30;
    const ty = mid - 27;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(tx, ty, 54, 54, 12);
    ctx.clip();
    const img = images[items.findIndex(r => r.item === item)];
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

    // Name, category · target, note
    const textH = name.length * 20 + 20 + note.length * 17;
    let ty2 = mid - textH / 2 + 15;
    ctx.fillStyle = C.ink;
    ctx.font = `600 16px ${BODY}`;
    name.forEach(line => {
      ctx.fillText(line, textX, ty2);
      ty2 += 20;
    });
    ctx.fillStyle = category.color;
    ctx.beginPath();
    ctx.roundRect(textX, ty2 - 8, 8, 8, 2);
    ctx.fill();
    ctx.font = `400 14px ${BODY}`;
    ctx.fillStyle = C.mute;
    const label = `${category.name}`;
    ctx.fillText(label, textX + 14, ty2);
    const target = fmtTarget(item);
    if (target) {
      const x = textX + 14 + ctx.measureText(`${label} · `).width;
      ctx.fillText(' · ', textX + 14 + ctx.measureText(label).width, ty2);
      ctx.fillStyle = C.ink;
      ctx.font = `600 14px ${BODY}`;
      ctx.fillText(target, x, ty2);
    }
    ty2 += 17;
    ctx.fillStyle = C.faint;
    ctx.font = `italic 400 13px ${BODY}`;
    note.forEach(line => {
      ctx.fillText(line, textX, ty2);
      ty2 += 17;
    });
    ry += h;
  });
  y += listH + 18;

  // Footer
  ctx.fillStyle = C.faint;
  ctx.font = `400 13px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.fillText('Made with Reps', W / 2, y + 4);
  y += 18;

  // Crop to the content
  const out = document.createElement('canvas');
  out.width = W * S;
  out.height = Math.ceil(y * S);
  out.getContext('2d').drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) => out.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not draw the image'))), 'image/png'));
}
