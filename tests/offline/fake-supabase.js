// A small stand-in for the parts of Supabase the app uses (REST, RPCs,
// storage, auth token renewal), answering inside Playwright. Its data lives in
// memory, so a test can check what the server ends up with. It also refuses
// what the real database would refuse and the app must never send (unknown
// exercise or plan ids, e.g. temporary ones).
//
// net modes: 'online', 'down' (no connection), 'hang' (no answer ever),
// 'flaky' (some requests fail, some answers get lost after the change was
// made, a few hang), 'slow' (every answer takes 2 s).

const USER = '69eaa5a4-0000-4000-8000-000000000001';

class HttpError extends Error {
  constructor(status, body) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

function seed({ trainings = 0 } = {}) {
  const categories = ['Chest', 'Back', 'Legs', 'Shoulders', 'Biceps', 'Triceps', 'Core', 'Cardio', 'Mobility']
    .map((name, i) => ({ id: i + 1, name, color: ['#257de0', '#f47230', '#00b894', '#008a17', '#f2a600', '#ee7fac', '#7b4fd6', '#8c564b', '#9a9ca1'][i] }));
  const names = [
    ['Bench press', 1], ['Incline press', 1], ['Row', 2], ['Lat pulldown', 2], ['Squat', 3], ['Deadlift', 3], ['Leg press', 3],
    ['Shoulder press', 4], ['Lateral raise', 4], ['Curl', 5], ['Hammer curl', 5], ['Pushdown', 6], ['Plank', 7], ['Run', 8],
  ];
  const exercises = names.map(([name, cat], i) => ({
    id: i + 1, name, category_id: cat, measure: ['Plank', 'Run'].includes(name) ? 'time' : 'reps', image_path: null, archived: false, created_by: null,
  }));
  const plans = [{ id: 1, client_id: '00000000-0000-4000-8000-0000000000a1', name: 'Full body', abbr: 'FB', color: '#008a17', note: 'Circuits.',
    items: [1, 3, 5, 8].map((exercise_id, i) => ({ id: i + 1, position: i + 1, exercise_id, sets: 3, sets_max: 4, value_min: 8, value_max: 10, weight_kg: null, note: null })) }];
  const db = {
    profile: { id: USER, is_admin: false, weight_step: 2.5 },
    categories, exercises, plans, favourites: new Set([1]), goals: new Map(), issues: [],
    trainings: new Map(), batches: new Set(), images: new Map(), ids: { exercise: 100, plan: 10, training: 1000, row: 100000 },
  };
  for (let n = 0; n < trainings; n++) {
    const start = Date.now() - (n + 1) * 2 * 864e5;
    const cid = `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
    const t = { id: db.ids.training++, client_id: cid, revision: 1, archived: false, started_at: iso(start), ended_at: iso(start + 3600e3),
      note: null, plan_id: 1, items: new Map() };
    for (let k = 0; k < 6; k++) {
      const item = { id: db.ids.row++, client_id: uuidFrom(n * 100 + k, 'b'), position: k + 1, kind: 'exercise',
        exercise_id: (k % 10) + 1, break_seconds: null, break_started_at: null, started_at: null, ended_at: null, note: null, sets: new Map() };
      for (let i = 0; i < 4; i++) {
        const sid = uuidFrom(n * 1000 + k * 10 + i, 'c');
        item.sets.set(sid, { id: db.ids.row++, client_id: sid, position: i + 1, value: 10, weight_kg: 40, continues: false, is_break: false });
      }
      t.items.set(item.client_id, item);
    }
    db.trainings.set(cid, t);
  }
  return db;
}

const iso = ms => new Date(ms).toISOString();
const uuidFrom = (n, c) => `00000000-0000-4000-${c}000-${String(n).padStart(12, '0')}`;

/** A training as PostgREST would return it with the app's nested select. */
function trainingRow(t) {
  const { items, ...row } = t;
  return {
    ...row,
    training_items: [...items.values()].map(({ sets, ...item }) => ({ ...item, sets: [...sets.values()].map(s => ({ ...s })) })),
  };
}

const planRow = ({ items, ...p }) => ({ ...p, plan_items: items.map(i => ({ ...i })) });

class FakeSupabase {
  constructor(options = {}) {
    this.db = seed(options);
    this.user = USER;
    this.mode = 'online';
    this.flaky = { fail: 0.25, lose: 0.15, hang: 0.03 };
    this.loseNext = null; // a path part: the next request to it is applied, but its answer is lost
    this.auth = 'ok'; // 'revoked': token renewals are refused (the login is gone)
    this.refuse = null; // { method, path }: such requests get a 400 (a check failed)
    this.slowReads = 0; // ms: reads are answered with the data as it was when asked, this much later
    this.calls = [];
    this.errors = []; // what the server refused (a test may expect none)
  }

  /** The route handler for context.route(/supabase\.co/). */
  async handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const call = { at: Date.now(), method: req.method(), path: url.pathname, search: url.search, body: req.postData(), mode: this.mode };
    this.calls.push(call);
    const mode = this.mode;
    if (mode === 'down') return route.abort('internetdisconnected');
    if (mode === 'hang' || (mode === 'flaky' && Math.random() < this.flaky.hang)) return new Promise(() => {});
    if (mode === 'flaky' && Math.random() < this.flaky.fail) return route.abort('connectionreset');
    if (mode === 'slow') await new Promise(r => setTimeout(r, 2000));
    let status = 200;
    let body = null;
    let type = 'application/json';
    try {
      call.applied = true; // reached the server (the answer may still get lost)
      ({ status = 200, body, type = 'application/json' } = await this.answer(req, url));
      call.answer = body;
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      status = error.status;
      body = error.body;
      this.errors.push(`${req.method()} ${url.pathname}: ${error.message}`);
    }
    if (this.slowReads && req.method() === 'GET' && url.pathname.startsWith('/rest/')) await new Promise(r => setTimeout(r, this.slowReads));
    const lose = (mode === 'flaky' && Math.random() < this.flaky.lose) || (this.loseNext && url.pathname.includes(this.loseNext));
    if (lose) {
      if (this.loseNext && url.pathname.includes(this.loseNext)) this.loseNext = null;
      call.lost = true;
      return route.abort('connectionreset'); // applied, but the phone never hears back
    }
    return route.fulfill({ status, contentType: type, body: body === null ? '' : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  }

  async answer(req, url) {
    const p = url.pathname;
    const method = req.method();
    const q = url.searchParams;
    const json = () => JSON.parse(req.postData() || 'null');
    const one = (req.headers().accept ?? '').includes('vnd.pgrst.object');
    const out = (rows, status = 200) => ({ status, body: one ? (Array.isArray(rows) ? rows[0] ?? null : rows) : rows });
    const eq = name => q.get(name)?.replace(/^eq\./, '');
    const db = this.db;

    if (this.refuse && method === this.refuse.method && p.endsWith(this.refuse.path)) {
      this.calls.at(-1).forced = true; // refused by the test, not by a rule the real database has
      throw new HttpError(400, { code: '23514', message: 'new row violates check constraint' });
    }
    if (p.startsWith('/auth/v1/')) return this.authAnswer(p, url, json);
    if (p.startsWith('/storage/v1/')) return this.storage(req, p, json);

    if (p === '/rest/v1/rpc/sync_training') return { body: this.sync(json().doc) };
    if (p === '/rest/v1/rpc/save_plan') return { body: this.savePlan(json().doc) };
    if (p === '/rest/v1/rpc/my_exercise_ids') return { body: db.exercises.filter(e => e.created_by === USER).map(e => e.id) };
    if (p === '/rest/v1/rpc/save_training') throw new HttpError(400, { message: 'not in the fake' });
    // Plan codes (0023): this.shares maps a code to the plan shared with it.
    if (p === '/rest/v1/rpc/share_plan') {
      this.shares ??= new Map();
      const code = Array.from({ length: 8 }, () => '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 32)]).join('');
      this.shares.set(code, json().p_plan);
      return { body: JSON.stringify(code) }; // a JSON string, as PostgREST sends a text result
    }
    if (p === '/rest/v1/rpc/import_plan_share') {
      const code = String(json().p_code).replace(/[^0-9a-z]/gi, '').toUpperCase();
      return { body: this.shares?.get(code) ?? null };
    }
    // Watches (0021): a code waiting in this.pairing ({ code, name }), connected ones in this.watches.
    if (p === '/rest/v1/rpc/watch_pair_answer') {
      const { p_code: code, p_allow: allow } = json();
      if (!this.pairing || this.pairing.code !== code) return { body: null };
      const { name } = this.pairing;
      this.pairing = null;
      if (allow) (this.watches ??= []).push({ id: (this.watches?.length ?? 0) + 1, name, connected_at: new Date().toISOString() });
      return { body: JSON.stringify(name) }; // as PostgREST sends a text result
    }
    if (p === '/rest/v1/rpc/disconnect_watch') {
      this.watches = (this.watches ?? []).filter(w => w.id !== json().p_id);
      return { body: null };
    }
    if (p === '/rest/v1/watches') return { body: this.watches ?? [] };

    const table = p.replace('/rest/v1/', '');
    if (method === 'GET') {
      if (table === 'profiles') return out([db.profile]);
      if (table === 'categories') return out(db.categories);
      if (table === 'exercises') return out(db.exercises.map(({ created_by, ...e }) => e).sort((a, b) => a.name.localeCompare(b.name)));
      if (table === 'favourites') return out([...db.favourites].map(exercise_id => ({ exercise_id })));
      if (table === 'plans') return out(db.plans.map(planRow));
      if (table === 'weekly_goals') return out([...db.goals].map(([category_id, sets]) => ({ category_id, sets })));
      if (table === 'sync_issues') return out(db.issues);
      if (table === 'trainings') {
        let rows = [...db.trainings.values()];
        if (eq('client_id')) rows = rows.filter(t => t.client_id === eq('client_id'));
        if (q.get('archived') === 'eq.false') rows = rows.filter(t => !t.archived);
        if (q.get('ended_at') === 'is.null') rows = rows.filter(t => t.ended_at === null);
        rows.sort((a, b) => b.started_at.localeCompare(a.started_at));
        return out(rows.map(trainingRow));
      }
    }
    if (table === 'exercises' && method === 'POST') {
      const row = json();
      if (db.exercises.some(e => e.name.trim().toLowerCase() === row.name.trim().toLowerCase())) {
        throw new HttpError(409, { code: '23505', message: 'duplicate key value violates unique constraint "exercises_name_unique"' });
      }
      const e = { id: db.ids.exercise++, name: row.name, category_id: row.category_id, measure: row.measure ?? 'reps', image_path: null, archived: false, created_by: USER };
      db.exercises.push(e);
      const { created_by, ...shown } = e;
      return out([shown], 201);
    }
    if (table === 'exercises' && method === 'PATCH') {
      const e = db.exercises.find(x => x.id === Number(eq('id')));
      if (!e) throw new HttpError(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      Object.assign(e, json());
      return out([{ id: e.id }]);
    }
    if (table === 'favourites' && method === 'POST') {
      const { exercise_id } = json();
      this.mustExist('exercise', exercise_id);
      if (db.favourites.has(exercise_id)) throw new HttpError(409, { code: '23505', message: 'duplicate key value violates unique constraint "favourites_pkey"' });
      db.favourites.add(exercise_id);
      return { status: 201, body: null };
    }
    if (table === 'favourites' && method === 'DELETE') {
      db.favourites.delete(Number(eq('exercise_id')));
      return { status: 204, body: null };
    }
    if (table === 'plans' && method === 'DELETE') {
      db.plans = db.plans.filter(x => x.client_id !== eq('client_id'));
      for (const t of db.trainings.values()) if (t.plan_id !== null && !db.plans.some(x => x.id === t.plan_id)) t.plan_id = null;
      return { status: 204, body: null };
    }
    if (table === 'weekly_goals' && method === 'POST') {
      const { category_id, sets } = json();
      db.goals.set(category_id, sets);
      return { status: 201, body: null };
    }
    if (table === 'weekly_goals' && method === 'DELETE') {
      db.goals.delete(Number(eq('category_id')));
      return { status: 204, body: null };
    }
    if (table === 'profiles' && method === 'PATCH') {
      Object.assign(db.profile, json());
      return { status: 204, body: null };
    }
    if (table === 'sync_issues' && method === 'PATCH') {
      const issue = db.issues.find(i => i.id === Number(eq('id')));
      if (issue) Object.assign(issue, json());
      return { status: 204, body: null };
    }
    throw new HttpError(404, { message: `fake: no route for ${method} ${p}` });
  }

  mustExist(kind, id) {
    const found = kind === 'exercise' ? this.db.exercises.some(e => e.id === id) : this.db.plans.some(x => x.id === id);
    if (!found) throw new HttpError(409, { code: '23503', message: `insert or update violates foreign key constraint (${kind} ${id})` });
  }

  /** sync_training(doc): the changes of a batch, once per batch id (no conflict handling: the real one has that). */
  sync(doc) {
    const db = this.db;
    const cid = doc.training.client_id;
    let t = db.trainings.get(cid);
    if (db.batches.has(doc.batch_id)) return { status: 'saved', id: t?.id ?? null, revision: t?.revision ?? 0, issues: 0 };
    // Check everything before changing anything (the real one runs in a transaction).
    for (const ch of doc.items) if (ch.set?.exercise_id != null) this.mustExist('exercise', ch.set.exercise_id);
    if (doc.training.set?.plan_id != null) this.mustExist('plan', doc.training.set.plan_id);
    if (!t) {
      t = { id: db.ids.training++, client_id: cid, revision: 0, archived: false, started_at: null, ended_at: null, note: null, plan_id: null, counts_previous_week: false, items: new Map() };
      db.trainings.set(cid, t);
    }
    Object.assign(t, doc.training.set ?? {});
    const allSets = () => [...t.items.values()].flatMap(item => [...item.sets.values()].map(s => [item, s]));
    for (const ch of doc.items) {
      const item = t.items.get(ch.client_id) ?? { id: db.ids.row++, client_id: ch.client_id, sets: new Map() };
      Object.assign(item, ch.set);
      t.items.set(ch.client_id, item);
    }
    for (const ch of doc.sets) {
      const item = t.items.get(ch.item);
      if (!item) throw new HttpError(400, { message: `set ${ch.client_id} for unknown item ${ch.item}` });
      const found = allSets().find(([, s]) => s.client_id === ch.client_id);
      const row = found?.[1] ?? { id: db.ids.row++, client_id: ch.client_id };
      if (found && found[0] !== item) found[0].sets.delete(ch.client_id);
      Object.assign(row, ch.set);
      item.sets.set(ch.client_id, row);
    }
    for (const d of doc.deleted) {
      if (t.items.delete(d.client_id)) continue;
      for (const [item] of allSets()) item.sets.delete(d.client_id);
    }
    t.revision++;
    db.batches.add(doc.batch_id);
    return { status: 'saved', id: t.id, revision: t.revision, issues: 0 };
  }

  /** save_plan(doc) (0020): the whole plan, by its client id. */
  savePlan(doc) {
    if (!doc.client_id) throw new HttpError(400, { message: 'save_plan: client_id is required' });
    for (const i of doc.items) this.mustExist('exercise', i.exercise_id);
    let plan = this.db.plans.find(x => x.client_id === doc.client_id);
    if (!plan) {
      plan = { id: this.db.ids.plan++, client_id: doc.client_id };
      this.db.plans.push(plan);
    }
    Object.assign(plan, { name: doc.name, abbr: doc.abbr, color: doc.color ?? '#686a6e', note: doc.note ?? null });
    plan.items = doc.items.map((i, k) => ({ id: this.db.ids.row++, position: k + 1, ...i }));
    return plan.id;
  }

  storage(req, p, json) {
    const db = this.db;
    if (p.startsWith('/storage/v1/object/sign/') && req.method() === 'POST') {
      const { paths } = json();
      return { body: paths.map(path => ({ path, signedURL: `/object/sign/exercise-images/${path}?token=t`, error: null })) };
    }
    if (p.startsWith('/storage/v1/object/exercise-images/') && req.method() === 'POST') {
      const path = p.replace('/storage/v1/object/exercise-images/', '');
      const exerciseId = Number(path.split('/')[0]);
      this.mustExist('exercise', exerciseId);
      if (db.images.has(path)) throw new HttpError(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      db.images.set(path, req.postDataBuffer());
      return { body: { Key: `exercise-images/${path}`, Id: path } };
    }
    if (req.method() === 'GET') return { body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), type: 'image/jpeg' };
    throw new HttpError(404, { message: `fake: no storage route ${p}` });
  }

  authAnswer(p, url, json) {
    if (p === '/auth/v1/token') {
      if (this.auth === 'revoked') throw new HttpError(400, { code: 'refresh_token_already_used', error: 'invalid_grant', error_description: 'Invalid Refresh Token: Already Used', message: 'Invalid Refresh Token: Already Used' });
      return { body: session(this.user) };
    }
    if (p === '/auth/v1/otp') return { body: {} };
    if (p === '/auth/v1/verify') {
      this.auth = 'ok';
      return { body: session(this.user) };
    }
    if (p === '/auth/v1/user') return { body: session(this.user).user };
    if (p.startsWith('/auth/v1/user/oauth/grants')) return { body: this.grants ?? [] };
    if (p.startsWith('/auth/v1/oauth/authorizations/') && this.authorization) return { body: this.authorization };
    if (p === '/auth/v1/logout') return { status: 204, body: null };
    throw new HttpError(404, { message: `fake: no auth route ${p}` });
  }

  // What the server has, for the tests.
  trainings() {
    return [...this.db.trainings.values()].map(trainingRow);
  }
}

/** A session as the auth server returns it (the signature is not checked by the fake). */
function session(user, expiresIn = 3600) {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const payload = Buffer.from(JSON.stringify({ sub: user, exp, role: 'authenticated', aud: 'authenticated' })).toString('base64url');
  return {
    access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`, refresh_token: `r-${Math.random().toString(36).slice(2)}`, token_type: 'bearer',
    expires_in: expiresIn, expires_at: exp, user: { id: user, aud: 'authenticated', role: 'authenticated', email: 'tester@example.com' },
  };
}

module.exports = { FakeSupabase, session, USER };
