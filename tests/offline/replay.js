// Checks the fake against the real database. Everything a test made the app
// send (and the fake applied) is sent again, in the same order and as the same
// user, to a local Postgres with all migrations (RLS, sync_training(),
// save_plan(), the checks). What the real database ends up with must match
// what the fake ended up with. Run: REPLAY=1 node run.js
//
// Needs a local Postgres reachable as `su postgres -c psql` (as in Claude's
// cloud sessions; start it with `service postgresql start`).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { FakeSupabase } = require('./fake-supabase');

const ROOT = path.resolve(__dirname, '../..');
const TEMPLATE = 'reps_replay_template';
const sh = cmd => execFileSync('su', ['postgres', '-c', cmd], { stdio: ['pipe', 'pipe', 'pipe'] }).toString();
const lit = value => `'${String(value).replace(/'/g, "''")}'`;
const json = value => `${lit(JSON.stringify(value))}::jsonb`;

/** Runs SQL as the test user; returns [rows text, error text]. */
function asUser(dbName, user, sql) {
  const prelude = `select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: user, role: 'authenticated' }))}, false);
set role authenticated;\n`;
  try {
    const out = execFileSync('su', ['postgres', '-c', `psql -X -q -At -v ON_ERROR_STOP=1 -d ${dbName}`],
      { input: prelude + sql, stdio: ['pipe', 'pipe', 'pipe'] }).toString();
    return [out.split('\n').filter(Boolean).slice(1).join('\n'), null];
  } catch (error) {
    return [null, String(error.stderr).trim()];
  }
}

/** The database with all migrations and the fake's starting data, made once. */
function template(fake) {
  try {
    sh(`dropdb --if-exists ${TEMPLATE}`);
  } catch {
    // first run
  }
  sh(`createdb ${TEMPLATE}`);
  const files = ['supabase/tests/local_stub.sql', ...fs.readdirSync(path.join(ROOT, 'supabase/migrations')).sort().map(f => `supabase/migrations/${f}`)];
  execFileSync('su', ['postgres', '-c', `psql -X -q -v ON_ERROR_STOP=1 -d ${TEMPLATE} ${files.map(f => `-f ${path.join(ROOT, f)}`).join(' ')}`], { stdio: 'pipe' });
  const db = fake.db;
  const seed = [
    `insert into auth.users (id, email) values (${lit(fake.user)}, 'tester@example.com');`,
    `update public.profiles set weight_step = ${db.profile.weight_step} where id = ${lit(fake.user)};`,
    ...db.categories.filter(c => c.id > 6).map(c => `insert into public.categories (id, name, color, sort) overriding system value values (${c.id}, ${lit(c.name)}, ${lit(c.color)}, ${c.id});`),
    ...db.exercises.map(e => `insert into public.exercises (id, name, category_id, measure) overriding system value values (${e.id}, ${lit(e.name)}, ${e.category_id}, ${lit(e.measure)});`),
    `select setval(pg_get_serial_sequence('public.exercises', 'id'), ${db.ids.exercise - 1});`,
    ...db.plans.map(p => `insert into public.plans (id, client_id, user_id, name, abbr, color, note) overriding system value values (${p.id}, ${lit(p.client_id)}, ${lit(fake.user)}, ${lit(p.name)}, ${lit(p.abbr)}, ${lit(p.color)}, ${lit(p.note)});`),
    ...db.plans.flatMap(p => p.items.map(i => `insert into public.plan_items (plan_id, position, exercise_id, sets, sets_max, value_min, value_max) values (${p.id}, ${i.position}, ${i.exercise_id}, ${i.sets}, ${i.sets_max}, ${i.value_min}, ${i.value_max});`)),
    `select setval(pg_get_serial_sequence('public.plans', 'id'), ${db.ids.plan - 1});`,
    ...[...db.favourites].map(id => `insert into public.favourites (user_id, exercise_id) values (${lit(fake.user)}, ${id});`),
  ];
  execFileSync('su', ['postgres', '-c', `psql -X -q -v ON_ERROR_STOP=1 -d ${TEMPLATE}`], { input: seed.join('\n'), stdio: 'pipe' });
}

/** Ids the fake gave → ids the real database gave (they can differ: a failed insert still uses up a number). */
function mapper() {
  const ids = { exercise: new Map(), plan: new Map() };
  const walk = value => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k,
      k === 'exercise_id' && ids.exercise.has(v) ? ids.exercise.get(v)
        : k === 'plan_id' && ids.plan.has(v) ? ids.plan.get(v)
          : walk(v)]));
  };
  return { ids, walk, ex: id => ids.exercise.get(Number(id)) ?? Number(id) };
}

/** One request the app sent, as SQL. */
function statement(call, m) {
  const body = call.body && !call.path.startsWith('/storage/') ? m.walk(JSON.parse(call.body)) : null;
  const q = new URLSearchParams(call.search);
  const eq = name => q.get(name)?.replace(/^eq\./, '');
  const table = call.path.replace('/rest/v1/', '');
  const set = fields => Object.entries(fields).map(([k, v]) => `${k} = ${v === null ? 'null' : lit(v)}`).join(', ');
  if (call.path === '/rest/v1/rpc/sync_training') return `select public.sync_training(${json(body.doc)})::text;`;
  if (call.path === '/rest/v1/rpc/save_plan') return `select public.save_plan(${json(body.doc)});`;
  if (call.path.startsWith('/storage/v1/object/exercise-images/')) {
    const [id, file] = call.path.replace('/storage/v1/object/exercise-images/', '').split('/');
    return `insert into storage.objects (bucket_id, name) values ('exercise-images', ${lit(`${m.ex(id)}/${file}`)}) returning name;`;
  }
  if (call.path.startsWith('/storage/') || call.path.startsWith('/auth/') || call.path.startsWith('/rest/v1/rpc/my_')) return null;
  if (table === 'exercises' && call.method === 'POST') return `insert into public.exercises (name, category_id, measure) values (${lit(body.name)}, ${body.category_id}, ${lit(body.measure)}) returning id;`;
  if (table === 'exercises' && call.method === 'PATCH') {
    if (body.image_path) body.image_path = body.image_path.replace(/^\d+/, n => m.ex(n));
    return `update public.exercises set ${set(body)} where id = ${m.ex(eq('id'))} returning id;`;
  }
  if (table === 'favourites' && call.method === 'POST') return `insert into public.favourites (exercise_id) values (${body.exercise_id});`;
  if (table === 'favourites' && call.method === 'DELETE') return `delete from public.favourites where exercise_id = ${m.ex(eq('exercise_id'))};`;
  if (table === 'plans' && call.method === 'DELETE') {
    return eq('client_id') ? `delete from public.plans where client_id = ${lit(eq('client_id'))};` : `delete from public.plans where id = ${m.ids.plan.get(Number(eq('id'))) ?? eq('id')};`;
  }
  if (table === 'weekly_goals' && call.method === 'POST') {
    return `insert into public.weekly_goals (category_id, sets) values (${body.category_id}, ${body.sets}) on conflict (user_id, category_id) do update set sets = excluded.sets;`;
  }
  if (table === 'weekly_goals' && call.method === 'DELETE') return `delete from public.weekly_goals where category_id = ${eq('category_id')};`;
  if (table === 'profiles' && call.method === 'PATCH') return `update public.profiles set ${set(body)} where id = ${lit(eq('id'))};`;
  if (table === 'sync_issues' && call.method === 'PATCH') return `update public.sync_issues set ${set(body)} where id = ${eq('id')};`;
  if (call.method === 'GET') return null;
  throw new Error(`replay: no SQL for ${call.method} ${call.path}`);
}

/** What a database has, in one comparable shape. `ex`/`plan` turn real ids into the fake's. */
function stateOf(dbName, user) {
  const [out, error] = asUser(dbName, user, `select json_build_object(
    'exercises', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'category_id', category_id, 'measure', measure, 'image', image_path is not null) order by name), '[]') from public.exercises),
    'favourites', (select coalesce(json_agg(exercise_id order by exercise_id), '[]') from public.favourites),
    'plans', (select coalesce(json_agg(json_build_object('id', id, 'client_id', client_id, 'name', name, 'abbr', abbr, 'note', note,
       'items', (select coalesce(json_agg(json_build_object('exercise_id', exercise_id, 'sets', sets, 'sets_max', sets_max, 'value_min', value_min, 'value_max', value_max) order by position), '[]') from public.plan_items i where i.plan_id = p.id)) order by name), '[]') from public.plans p),
    'goals', (select coalesce(json_object_agg(category_id, sets), '{}') from public.weekly_goals),
    'weight_step', (select weight_step from public.profiles where id = auth.uid()),
    'issues', (select count(*) from public.sync_issues),
    'trainings', (select coalesce(json_agg(json_build_object('client_id', t.client_id, 'archived', t.archived, 'ended', t.ended_at is not null, 'plan_id', t.plan_id, 'note', t.note,
       'items', (select coalesce(json_agg(json_build_object('client_id', i.client_id, 'kind', i.kind, 'exercise_id', i.exercise_id, 'break_seconds', i.break_seconds,
          'sets', (select coalesce(json_agg(json_build_object('client_id', s.client_id, 'value', s.value, 'weight', s.weight_kg::float, 'continues', s.continues, 'is_break', s.is_break) order by s.position), '[]') from public.sets s where s.item_id = i.id)) order by i.position), '[]') from public.training_items i where i.training_id = t.id)) order by t.started_at), '[]') from public.trainings t)
  )::text;`);
  if (error) throw new Error(`replay: reading the real database failed: ${error}`);
  return JSON.parse(out);
}

/** The fake's data in the same shape. */
function fakeState(fake) {
  const db = fake.db;
  const byPos = (a, b) => a.position - b.position;
  return {
    exercises: db.exercises.map(e => ({ id: e.id, name: e.name, category_id: e.category_id, measure: e.measure, image: e.image_path != null })).sort((a, b) => a.name.localeCompare(b.name)),
    favourites: [...db.favourites].sort((a, b) => a - b),
    plans: db.plans.map(p => ({ id: p.id, client_id: p.client_id, name: p.name, abbr: p.abbr, note: p.note ?? null,
      items: p.items.map(i => ({ exercise_id: i.exercise_id, sets: i.sets ?? null, sets_max: i.sets_max ?? null, value_min: i.value_min ?? null, value_max: i.value_max ?? null })) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    goals: Object.fromEntries([...db.goals].map(([k, v]) => [String(k), v])),
    weight_step: Number(db.profile.weight_step),
    issues: 0,
    trainings: [...db.trainings.values()].sort((a, b) => a.started_at.localeCompare(b.started_at)).map(t => ({
      client_id: t.client_id, archived: t.archived, ended: t.ended_at !== null, plan_id: t.plan_id, note: t.note ?? null,
      items: [...t.items.values()].sort(byPos).map(i => ({ client_id: i.client_id, kind: i.kind, exercise_id: i.exercise_id ?? null, break_seconds: i.break_seconds ?? null,
        sets: [...i.sets.values()].sort(byPos).map(s => ({ client_id: s.client_id, value: s.value, weight: s.weight_kg === null || s.weight_kg === undefined ? null : Number(s.weight_kg), continues: Boolean(s.continues), is_break: Boolean(s.is_break) })) })),
    })),
  };
}

let made = false;

/** Replays a finished test's requests; throws if the real database ends up different. */
function replay(fake, name) {
  if (!made) {
    template(new FakeSupabase()); // the data every test starts from
    made = true;
  }
  const dbName = `reps_replay_${process.pid}`;
  try {
    sh(`dropdb --if-exists ${dbName}`);
  } catch {
    // none
  }
  sh(`createdb -T ${TEMPLATE} ${dbName}`);
  const m = mapper();
  const refused = [];
  try {
    for (const call of fake.calls.filter(c => c.applied && !c.forced)) {
      const sql = statement(call, m);
      if (!sql) continue;
      const [out, error] = asUser(dbName, fake.user, sql);
      if (error) {
        refused.push(`${call.method} ${call.path}: ${error.split('\n').find(l => l.includes('ERROR')) ?? error}`);
        continue;
      }
      if (call.path === '/rest/v1/exercises' && call.method === 'POST') {
        const answer = Array.isArray(call.answer) ? call.answer[0] : call.answer;
        m.ids.exercise.set(answer.id, Number(out));
      }
      if (call.path === '/rest/v1/rpc/save_plan') m.ids.plan.set(Number(call.answer), Number(out));
    }
    const real = stateOf(dbName, fake.user);
    const back = { exercise: new Map([...m.ids.exercise].map(([a, b]) => [b, a])), plan: new Map([...m.ids.plan].map(([a, b]) => [b, a])) };
    for (const e of real.exercises) e.id = back.exercise.get(e.id) ?? e.id;
    real.favourites = real.favourites.map(id => back.exercise.get(id) ?? id).sort((a, b) => a - b);
    for (const p of real.plans) {
      p.id = back.plan.get(p.id) ?? p.id;
      for (const i of p.items) i.exercise_id = back.exercise.get(i.exercise_id) ?? i.exercise_id;
    }
    for (const t of real.trainings) {
      t.plan_id = back.plan.get(t.plan_id) ?? t.plan_id;
      for (const i of t.items) i.exercise_id = back.exercise.get(i.exercise_id) ?? i.exercise_id;
    }
    real.weight_step = Number(real.weight_step);
    const byName = (a, b) => a.name.localeCompare(b.name);
    real.exercises.sort(byName);
    real.plans.sort(byName);
    const expected = fakeState(fake);
    const differences = Object.keys(expected).filter(k => JSON.stringify(real[k]) !== JSON.stringify(expected[k]));
    // Refusals the fake also gave (e.g. a duplicate name sent again after a lost answer) are expected.
    const unexpected = refused.filter(r => !fake.errors.some(e => r.startsWith(e.split(':')[0])));
    if (differences.length || unexpected.length) {
      const detail = differences.map(k => `${k}:\n    real ${JSON.stringify(real[k])}\n    fake ${JSON.stringify(expected[k])}`).join('\n  ');
      throw new Error(`the real database differs from the fake (${name})\n  ${detail}${unexpected.length ? `\n  refused by the real database:\n    ${unexpected.join('\n    ')}` : ''}`);
    }
    return fake.calls.filter(c => c.applied && !c.forced && statement(c, mapper())).length;
  } finally {
    sh(`dropdb --if-exists ${dbName}`);
  }
}

module.exports = { replay };
