import { graphemes } from './text.js';

const pad = n => String(n).padStart(2, '0');

export const fmtDay = ms => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtShortDate = date => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const fmtTime = ms => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Seconds as minutes and seconds: 45 → "0:45", 90 → "1:30", 900 → "15:00". */
export function fmtSeconds(total) {
  const t = Math.max(0, Math.round(total));
  return `${Math.floor(t / 60)}:${pad(t % 60)}`;
}

// Durations are typed like on a microwave: digits fill from the right, the
// last two are seconds. 1500 → 15:00, 130 → 1:30, 90 → 0:90 (= 1:30).
const MAX_DIGITS = 4;

/** The digits typed so far, shown as m:ss ("" when none). */
export function fmtTyped(text) {
  const digits = String(text).replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS);
  if (!digits) return '';
  const padded = digits.padStart(3, '0');
  return `${Number(padded.slice(0, -2))}:${padded.slice(-2)}`;
}

/** Seconds from "m:ss" (or digits typed as above); null for empty input. */
export function parseDuration(text) {
  const typed = fmtTyped(text);
  if (!typed) return null;
  const [m, s] = typed.split(':').map(Number);
  return m * 60 + s;
}

/** A logged value: seconds as "1:30" for timed exercises, else the number. */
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

/** A length in minutes, rounded: "45min", "1h 30min", "2h". */
export function fmtHoursMinutes(ms) {
  const total = Math.max(0, Math.round(ms / 6e4));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m}min`;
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
