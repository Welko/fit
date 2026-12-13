// A finished training drawn as a PNG, for sharing in chats: date and times,
// sets per category, then each exercise with its sets as chips.
import { categoryById, exerciseById, planById } from '../data/state.js';
import { imageUrl } from '../data/images.js';
import { fmtTime } from '../format.js';
import { setsByCategory } from '../stats.js';
import { state } from '../data/state.js';
import { breakText, setLines, shareDate } from '../data/training-text.js';
import { BODY, C, COND, PAD, S, W, cropToPng, drawThumb, loadFonts, loadImage, roundRect, wrap } from './canvas.js';

const CHIP_H = 26;
const CHIP_GAP = 6;
const CHIP = '#f0f0ec';

/** Lays chips out in rows within `width`; returns [{text, rest, x, row}] and the row count. */
function flow(ctx, lines, width) {
  let x = 0, row = 0;
  const chips = lines.map(line => {
    ctx.font = line.rest ? `italic 400 13px ${BODY}` : `600 16px ${COND}`;
    const w = ctx.measureText(line.text).width + (line.rest ? 4 : 20);
    if (x && x + w > width) { x = 0; row++; }
    const chip = { ...line, x, w, row };
    x += w + CHIP_GAP;
    return chip;
  });
  return { chips, rows: lines.length ? row + 1 : 0 };
}

export async function trainingImage(training) {
  await loadFonts();
  const exercises = training.items.filter(i => i.kind === 'exercise' && setLines(i).length);
  const images = new Map(await Promise.all(exercises.map(async i => [i, await loadImage(imageUrl(exerciseById(i.exerciseId).imagePath))])));

  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = 8000 * S; // cropped at the end
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, 8000);

  // Header: date; times, length, plan
  let y = 28;
  ctx.fillStyle = C.ink;
  ctx.font = `700 38px ${COND}`;
  ctx.fillText(shareDate(training.start), PAD, y + 30);
  const minutes = Math.round((training.end - training.start) / 6e4);
  const length = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
  ctx.fillStyle = C.mute;
  ctx.font = `400 15px ${BODY}`;
  ctx.fillText([`${fmtTime(training.start)} – ${fmtTime(training.end)}`, length, planById(training.planId)?.name].filter(Boolean).join(' · '), PAD, y + 54);
  y += 84;

  // Sets per category
  const counts = setsByCategory([training]);
  let x = PAD;
  ctx.font = `400 14px ${BODY}`;
  for (const c of state.categories.filter(c => counts[c.id])) {
    const label = `${c.name} ${counts[c.id]}`;
    const w = 14 + ctx.measureText(label).width + 14;
    if (x + w > W - PAD) { x = PAD; y += 22; }
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.roundRect(x, y - 9, 9, 9, 2);
    ctx.fill();
    ctx.fillStyle = C.mute;
    ctx.fillText(label, x + 14, y);
    x += w;
  }
  y += 18;

  // Training note
  if (training.note?.trim()) {
    ctx.font = `400 14px ${BODY}`;
    const lines = wrap(ctx, training.note.trim(), W - PAD * 2 - 28);
    const h = lines.length * 20 + 22;
    roundRect(ctx, PAD, y, W - PAD * 2, h, 14, C.card);
    ctx.fillStyle = C.note;
    lines.forEach((line, i) => ctx.fillText(line, PAD + 14, y + 26 + i * 20));
    y += h + 14;
  }

  // Exercises and breaks between them, measured first so the card can be drawn behind them
  const textX = PAD + 14 + 54 + 12;
  const textW = W - PAD - 14 - textX;
  const rows = [];
  for (const item of training.items) {
    if (item.kind === 'break') {
      if (item.breakSeconds !== null && rows.length) rows.push({ item, h: 34 });
      continue;
    }
    if (!exercises.includes(item)) continue;
    const exercise = exerciseById(item.exerciseId);
    ctx.font = `600 16px ${BODY}`;
    const name = wrap(ctx, exercise.name, textW);
    ctx.font = `italic 400 13px ${BODY}`;
    const note = item.note?.trim() ? wrap(ctx, item.note.trim(), textW) : [];
    const sets = flow(ctx, setLines(item), textW);
    const h = 16 + name.length * 20 + 20 + 10 + sets.rows * (CHIP_H + CHIP_GAP) + note.length * 17 + 10;
    rows.push({ item, exercise, name, note, sets, h: Math.max(h, 86) });
  }
  if (rows.at(-1)?.item.kind === 'break') rows.pop(); // no break after the last exercise
  const listH = rows.reduce((sum, r) => sum + r.h, 0) + 8;
  roundRect(ctx, PAD, y, W - PAD * 2, listH, 18, C.card);
  let ry = y + 4;
  rows.forEach((row, k) => {
    if (row.item.kind === 'break') {
      ctx.fillStyle = C.faint;
      ctx.font = `italic 400 13px ${BODY}`;
      ctx.textAlign = 'center';
      const note = row.item.note?.trim();
      ctx.fillText(`⏳ ${breakText(row.item)}${note ? ` · ${note}` : ''}`, W / 2, ry + 22, W - PAD * 2 - 40);
      ctx.textAlign = 'left';
      ry += row.h;
      return;
    }
    if (k && rows[k - 1].item.kind !== 'break') {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD + 14, ry, W - PAD * 2 - 28, 1);
    }
    const category = categoryById(row.exercise.categoryId);
    drawThumb(ctx, images.get(row.item), row.exercise, PAD + 14, ry + 14);
    let ty = ry + 16 + 15;
    ctx.fillStyle = C.ink;
    ctx.font = `600 16px ${BODY}`;
    row.name.forEach(line => { ctx.fillText(line, textX, ty); ty += 20; });
    ctx.fillStyle = category.color;
    ctx.beginPath();
    ctx.roundRect(textX, ty - 8, 8, 8, 2);
    ctx.fill();
    ctx.fillStyle = C.mute;
    ctx.font = `400 14px ${BODY}`;
    ctx.fillText(category.name, textX + 14, ty);
    ty += 14;
    for (const chip of row.sets.chips) {
      const cy = ty + chip.row * (CHIP_H + CHIP_GAP);
      if (chip.rest) {
        ctx.fillStyle = C.faint;
        ctx.font = `italic 400 13px ${BODY}`;
        ctx.fillText(chip.text, textX + chip.x + 2, cy + 18);
      } else {
        roundRect(ctx, textX + chip.x, cy, chip.w, CHIP_H, 8, CHIP);
        ctx.fillStyle = C.ink;
        ctx.font = `600 16px ${COND}`;
        ctx.fillText(chip.text, textX + chip.x + 10, cy + 19);
      }
    }
    ty += row.sets.rows * (CHIP_H + CHIP_GAP) + 12;
    ctx.fillStyle = C.faint;
    ctx.font = `italic 400 13px ${BODY}`;
    row.note.forEach(line => { ctx.fillText(line, textX, ty); ty += 17; });
    ry += row.h;
  });
  y += listH + 18;

  ctx.fillStyle = C.faint;
  ctx.font = `400 13px ${BODY}`;
  ctx.textAlign = 'center';
  ctx.fillText('Made with Reps', W / 2, y + 4);
  return cropToPng(canvas, y + 18);
}
