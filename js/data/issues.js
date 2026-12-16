// Sync issues (0019): changes the server could not save as they were (e.g. the
// same set changed on the phone and the watch at once). They are kept on the
// server, listed in the app until the user marks them resolved, never dropped.
import { call, db } from '../supabase.js';
import { exerciseById, state } from './state.js';
import { fmtValue, plural } from '../format.js';
import { applyAll, defineKind, enqueue, failed, sentMark } from './outbox.js';

export const ISSUE_COLUMNS = 'id, created_at, source, training_client_id, started_at, reason, doc, resolved_at';

export const toIssue = row => ({
  id: row.id,
  created: Date.parse(row.created_at),
  start: row.started_at ? Date.parse(row.started_at) : null,
  trainingId: row.training_client_id,
  source: row.source,
  reason: row.reason,
  doc: row.doc,
  resolved: row.resolved_at !== null,
});

export async function loadIssues() {
  const mark = sentMark();
  const rows = await call(db.from('sync_issues').select(ISSUE_COLUMNS).order('created_at', { ascending: false }));
  state.issues = rows.map(toIssue);
  applyAll(mark); // marked resolved on this phone, maybe not yet on the server
}

export const unresolved = () => state.issues.filter(i => !i.resolved);
/** Open things in the Unsaved changes list: conflicts not resolved yet, and changes this phone could not save. */
export const needsLook = () => unresolved().length + failed().length;

// { id, resolved, at }
defineKind('issue.resolve', {
  apply(p) {
    const issue = state.issues.find(i => i.id === p.id);
    if (issue) issue.resolved = p.resolved;
  },
  async send(p) {
    await call(db.from('sync_issues').update({ resolved_at: p.resolved ? new Date(p.at).toISOString() : null }).eq('id', p.id));
  },
  describe: () => 'resolved mark of an unsaved change',
});

/** Marks an issue resolved, or not. */
export function setResolved(issue, resolved) {
  enqueue('issue.resolve', `issue:${issue.id}`, { id: issue.id, resolved, at: Date.now() });
}

const FROM = { garmin: 'From the watch', ai: 'From an AI app', phone: 'From the app' };

/** Why it was not saved, in words that fit any device; and where it came from. */
export function issueReason(issue) {
  const d = issue.doc ?? {};
  const why = {
    conflict: 'It was changed on two devices at the same time.',
    removed_changed: 'It was removed on one device after being changed on another.',
    removed_with_sets: 'The exercise was removed on one device while sets were logged on another.',
    discarded: 'The training was discarded on another device.',
    removed: /exercise was removed/i.test(issue.reason)
      ? 'The exercise was removed on another device.'
      : 'It was changed on one device after being removed on another.',
  }[d.kind] ?? (/^This version/.test(issue.reason) ? 'The app that sent it does not match this version of Reps.' : issue.reason);
  return `${FROM[issue.source] ?? 'From another device'} · ${why}`;
}

// What an issue holds, as lines for the list: [what, value].

/** The exercise of an item, by its row id on the phone or the server. */
function exerciseOfItem(ref) {
  for (const t of state.trainings) {
    const item = t.items.find(i => i.clientId === ref || (i.id !== null && i.id === ref));
    if (item) return item.kind === 'break' ? null : exerciseById(item.exerciseId);
  }
  return undefined;
}

function setText(s, exercise) {
  if (s.is_break) return `Break ${fmtValue(s.value ?? 0, 'time')}`;
  if (s.value === null || s.value === undefined) return '';
  const value = fmtValue(s.value, exercise?.measure);
  return s.weight_kg !== null && s.weight_kg !== undefined ? `${value} × ${Number(s.weight_kg)} kg` : value;
}

function itemName(fields) {
  if (fields.kind === 'break') return 'Break';
  return exerciseById(fields.exercise_id)?.name ?? 'Exercise';
}

/** Lines for one issue, and its counts (for the short form of a resolved one). */
export function issueLines(issue) {
  const d = issue.doc ?? {};
  const lines = [];
  const items = new Map((d.items ?? []).map(i => [i.client_id, i.set ?? {}]));
  const nameFor = itemRef => {
    if (items.has(itemRef)) return itemName(items.get(itemRef));
    const e = exerciseOfItem(itemRef);
    return e === null ? 'Break' : e?.name ?? 'Set';
  };
  if (d.v !== undefined) {
    // a whole batch that could not be saved
    for (const s of d.sets ?? []) lines.push([nameFor(s.item), setText(s.set ?? {}, exerciseById(items.get(s.item)?.exercise_id))]);
    for (const [, fields] of items) if (fields.kind === 'break' && fields.break_seconds) lines.push(['Break', fmtValue(fields.break_seconds, 'time')]);
  } else if (d.kind === 'conflict') {
    const name = d.table === 'sets' ? nameFor(d.row?.item_id) : d.table === 'training_items' ? itemName(d.row ?? {}) : 'Training';
    const measure = d.table === 'sets' ? exerciseOfItem(d.row?.item_id)?.measure : undefined;
    const show = (field, v) => {
      if (v === null || v === undefined) return '–';
      if (field === 'value') return d.row?.is_break ? fmtValue(v, 'time') : fmtValue(v, measure);
      if (field === 'weight_kg') return `${Number(v)} kg`;
      if (field === 'break_seconds') return fmtValue(v, 'time');
      return String(v);
    };
    for (const [field, value] of Object.entries(d.not_saved ?? {})) {
      const label = { value: d.row?.is_break ? 'break' : measure === 'time' ? 'time' : 'reps', weight_kg: 'weight', note: 'note', break_seconds: 'break' }[field]
        ?? field.replace('_', ' ');
      lines.push([`${name} · ${label}`, `${show(field, value)} (saved: ${show(field, d.saved?.[field])})`]);
    }
  } else if (d.kind === 'removed_with_sets') {
    const e = exerciseById(d.row?.exercise_id);
    for (const s of d.sets ?? []) lines.push([e?.name ?? 'Exercise', setText(s, e)]);
  } else if (d.kind === 'removed_changed') {
    lines.push([nameFor(d.row?.item_id), setText(d.row ?? {}, undefined)]);
  } else if (d.change) {
    const f = d.change.set ?? {};
    if (d.table === 'sets') lines.push([nameFor(d.change.item), setText(f, undefined)]);
    else if (d.table === 'training_items') lines.push([itemName(f), f.kind === 'break' ? fmtValue(f.break_seconds ?? 0, 'time') : '']);
    else lines.push(['Training', '']);
  }
  const exercises = new Set(lines.map(([name]) => name.split(' · ')[0]).filter(n => n !== 'Break' && n !== 'Training')).size;
  const sets = lines.filter(([name]) => name !== 'Break' && name !== 'Training').length;
  return { lines, summary: [plural(exercises, 'exercise'), plural(sets, 'set')].join(' · ') };
}
