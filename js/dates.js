const DAY = 864e5;

export function startOfWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

export const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export const weekDays = monday => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const weekdayLetter = date => date.toLocaleDateString(undefined, { weekday: 'narrow' });

export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
}

/** "2026-11" */
export const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function monthStart(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1);
}
