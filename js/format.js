import { graphemes } from './text.js';

const pad = n => String(n).padStart(2, '0');

export const fmtDay = ms => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtShortDate = date => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const fmtTime = ms => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Seconds for display: 45 → "45s", 90 → "1m 30s", 600 → "10m". */
export function fmtSeconds(total) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}m${s ? ` ${s}s` : ''}` : `${s}s`;
}

/** A logged value: seconds as "1m30s" for timed exercises, else the number. */
export const fmtValue = (value, measure) => (measure === 'time' ? fmtSeconds(value) : value.toLocaleString());

/** "HH:MM", as time inputs expect. */
export function fmtTimeInput(ms) {
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 75 s → "1:15", 3700 s → "1:01:40" */
export function fmtDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** 1500 → "1.5k" */
export function fmtK(n) {
  if (n >= 10000) return `${(n / 1000).toFixed(0)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.0', '')}k`;
  return String(Math.round(n));
}

export function initials(name) {
  return name.split(/[\s-]+/).map(word => graphemes(word)[0] ?? '').slice(0, 2).join('').toUpperCase();
}

/** Same day as `ms`, at the "HH:MM" time. */
export function withTime(ms, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const date = new Date(ms);
  date.setHours(h, m, 0, 0);
  return date.getTime();
}

/** Accepts "2,5" as well as "2.5". Null for empty or invalid input. */
export function parseNumber(text) {
  const n = parseFloat(String(text).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
