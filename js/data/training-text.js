// A finished training as plain text, for sharing in chats. Lists use "- ".
import { exerciseById } from './state.js';
import { filledRows } from './trainings.js';
import { fmtSeconds } from '../format.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun, Dec 13 2026" */
export function shareDate(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
}

/** "10x 20kg", "45s", "1m 30s 10kg" */
export function fmtSet(set, measure) {
  const value = measure === 'time' ? fmtSeconds(set.value) : `${set.value}x`;
  return set.weight === null ? value : `${value} ${set.weight}kg`;
}

/** One line per set; a set continuing the one before joins its line with " + ". */
export function setLines(item) {
  const measure = exerciseById(item.exerciseId).measure;
  const lines = [];
  for (const set of filledRows(item)) {
    if (set.isBreak) lines.push({ rest: true, text: `${fmtSeconds(set.value)} rest` });
    else if (set.continues && lines.length && !lines.at(-1).rest) lines.at(-1).text += ` + ${fmtSet(set, measure)}`;
    else lines.push({ rest: false, text: fmtSet(set, measure) });
  }
  return lines;
}

export const breakText = item => `${Math.round(item.breakSeconds / 60)}min break`;

export function trainingText(training) {
  const blocks = [`Training on ${shareDate(training.start)}`];
  if (training.note?.trim()) blocks.push(training.note.trim());
  for (const item of training.items) {
    if (item.kind === 'break') {
      if (item.breakSeconds !== null) blocks.push(`⏳ ${breakText(item)}${item.note?.trim() ? ` (${item.note.trim()})` : ''}`);
      continue;
    }
    const lines = setLines(item);
    if (!lines.length) continue;
    blocks.push([
      exerciseById(item.exerciseId).name,
      ...(item.note?.trim() ? [`🗒️ ${item.note.trim()}`] : []),
      ...lines.map(l => `- ${l.rest ? '⏳ ' : ''}${l.text}`),
    ].join('\n'));
  }
  return `${blocks.join('\n\n')}\n`;
}
