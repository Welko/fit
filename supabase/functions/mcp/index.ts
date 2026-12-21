// Reps MCP server: lets a user's AI app (Claude, …) read and log their training.
//
// Remote MCP over Streamable HTTP, stateless (a fresh server per request).
// Auth: Supabase Auth's OAuth 2.1 server. The app gets a token for the user
// through oauth.html (the consent page); every database call here is made
// with that token and the publishable key, so Row Level Security applies
// exactly as in the app. No secret key is used.
//
// Deploy with JWT verification off: the function checks the token itself and
// must answer 401 with the metadata URL so MCP clients can find the login.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? 'https://tpwvkixdxrsszkrtdnrw.supabase.co';
// Public by design (also in config.js); RLS protects the data.
const PUBLISHABLE_KEY = Deno.env.get('REPS_PUBLISHABLE_KEY') ?? 'sb_publishable_jeZLYGlAocmvKA7D9awecg_JVJokwF7';
const RESOURCE = Deno.env.get('REPS_MCP_URL') ?? `${SUPABASE_URL}/functions/v1/mcp`;
const METADATA_URL = `${RESOURCE}/.well-known/oauth-protected-resource`;

const INSTRUCTIONS = `Reps is the user's personal training log (gym and home workouts).
- Exercise names follow "Base name (variant)", e.g. "Bench press (barbell)", "Row (cable, bend forward)". Search list_exercises: an exercise may exist under another name. AI apps cannot add exercises: if one is really missing, ask the user to add it in the Reps app.
- Weights are kg. Barbell weights are per side; cable weights are the number on the stack.
- A set's value is reps, or seconds for timed exercises (measure "time").
- A set with continues=true continues the set before it (e.g. a drop set) and does not count as a new set.
- Weekly goals are sets per category per week (Monday to Sunday).
- Times are ISO 8601. Ask the user for the date and time of a training rather than guessing.
- Ask the user before archiving a training or deleting a plan.
- Limits per user: 10 tool calls a minute and 40 a day; 5 new trainings or plans and 20 changes a day. Fetch only what you need.`;

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  withCors(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }));

function unauthorized(error?: string) {
  const params = [`resource_metadata="${METADATA_URL}"`];
  if (error) params.push(`error="${error}"`);
  return json({ error: error ?? 'unauthorized', error_description: 'Connect Reps to get a token.' }, 401, {
    'WWW-Authenticate': `Bearer ${params.join(', ')}`,
  });
}

/** OAuth 2.0 Protected Resource Metadata (RFC 9728): where to get a token. */
const resourceMetadata = () => ({
  resource: RESOURCE,
  authorization_servers: [`${SUPABASE_URL}/auth/v1`],
  bearer_methods_supported: ['header'],
  resource_name: 'Reps',
});

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^(\/functions\/v1)?\/mcp/, '') || '/';
  if (req.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));
  if (path.startsWith('/.well-known/oauth-protected-resource')) return json(resourceMetadata());
  if (path !== '/' && path !== '') return json({ error: 'not_found' }, 404);

  const token = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return unauthorized();
  const db = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return unauthorized('invalid_token');

  // Stateless: no server-to-client stream and no sessions to end.
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST, OPTIONS' });

  const server = buildServer(db);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return withCors(await transport.handleRequest(req));
}

Deno.serve(handle);

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

class UserError extends Error {}

function must<T>({ data, error }: { data: T; error: any }): T {
  if (error) throw new UserError(error.message);
  return data;
}

const ITEM_COLUMNS = 'id, position, kind, exercise_id, break_seconds, started_at, ended_at, note';
const SET_COLUMNS = 'position, value, weight_kg, continues, is_break';
const PLAN_COLUMNS = 'id, name, abbr, color, note, plan_items(position, exercise_id, sets, sets_max, value_min, value_max, weight_kg, note)';

/** Everything most tools need: categories and exercises, by id. */
async function catalog(db: SupabaseClient) {
  const [categories, exercises, favourites] = await Promise.all([
    db.from('categories').select('id, name').order('sort').then(must),
    db.from('exercises').select('id, name, category_id, measure, archived').order('name').then(must),
    db.from('favourites').select('exercise_id').then(must),
  ]);
  const category = new Map((categories as Row[]).map(c => [c.id, c.name as string]));
  const exercise = new Map((exercises as Row[]).map(e => [e.id, e]));
  const favourite = new Set((favourites as Row[]).map(f => f.exercise_id));
  return { categories: categories as Row[], exercises: exercises as Row[], category, exercise, favourite };
}
type Catalog = Awaited<ReturnType<typeof catalog>>;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** An exercise by id or exact name (case and spaces ignored); otherwise an error with suggestions. */
function findExercise(cat: Catalog, ref: string | number): Row {
  const id = Number(ref);
  if (Number.isInteger(id) && cat.exercise.has(id)) return cat.exercise.get(id)!;
  const name = norm(String(ref));
  const found = cat.exercises.filter(e => norm(e.name) === name);
  if (found.length) return found.find(e => !e.archived) ?? found[0];
  const base = name.replace(/\s*\(.*$/, '');
  const close = cat.exercises.filter(e => !e.archived && norm(e.name).includes(base)).slice(0, 8).map(e => e.name);
  throw new UserError(`No exercise called "${ref}".` + (close.length ? ` Similar: ${close.join('; ')}.` : ' Use list_exercises; if it is really missing, the user can add it in the Reps app.'));
}

function findCategory(cat: Catalog, ref: string): number {
  const found = cat.categories.find(c => norm(c.name) === norm(ref));
  if (!found) throw new UserError(`No category "${ref}". Categories: ${cat.categories.map(c => c.name).join(', ')}.`);
  return found.id;
}

/** Counted sets: not breaks, and not continuing the set before. */
const countSets = (sets: Row[]) => sets.filter(s => !s.is_break).filter((s, i) => i === 0 || !s.continues).length;

function setOut(s: Row, measure: string) {
  if (s.is_break) return { rest_seconds: s.value };
  const out: Row = { [measure === 'time' ? 'seconds' : 'reps']: s.value };
  if (s.weight_kg !== null) out.weight_kg = Number(s.weight_kg);
  if (s.continues) out.continues = true;
  return out;
}

function trainingOut(t: Row, cat: Catalog, plans: Map<number, string>) {
  const items = [...(t.training_items ?? [])].sort((a, b) => a.position - b.position).map((i: Row) => {
    if (i.kind === 'break') return { break_seconds: i.break_seconds };
    const e = cat.exercise.get(i.exercise_id) ?? {};
    const sets = [...(i.sets ?? [])].sort((a, b) => a.position - b.position);
    const out: Row = { exercise: e.name, exercise_id: i.exercise_id, category: cat.category.get(e.category_id), sets: sets.map(s => setOut(s, e.measure)) };
    if (i.note) out.note = i.note;
    if (i.started_at) out.started_at = i.started_at;
    if (i.ended_at) out.ended_at = i.ended_at;
    return out;
  });
  const out: Row = { id: t.id, client_id: t.client_id, started_at: t.started_at, ended_at: t.ended_at };
  if (t.plan_id) out.plan = plans.get(t.plan_id) ?? null;
  if (t.note) out.note = t.note;
  out.items = items;
  return out;
}

async function planNames(db: SupabaseClient) {
  const rows = (await db.from('plans').select('id, name').then(must)) as Row[];
  return new Map(rows.map(p => [p.id as number, p.name as string]));
}

// --- Dates in the user's time zone -----------------------------------------

function offsetMs(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date).map(p => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Midnight at the start of `day` (YYYY-MM-DD) in `timeZone`, as a Date. */
function zonedMidnight(day: string, timeZone: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const first = new Date(guess.getTime() - offsetMs(guess, timeZone));
  return new Date(guess.getTime() - offsetMs(first, timeZone));
}

/** Today's date (YYYY-MM-DD) in `timeZone`. */
const today = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

function mondayOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function checkZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw new UserError(`Unknown time zone "${timeZone}". Use an IANA name such as Europe/Lisbon.`);
  }
}

/** A date (YYYY-MM-DD, midnight in the time zone) or a full ISO time. */
const toInstant = (value: string, timeZone: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? zonedMidnight(value, timeZone) : new Date(value);

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });

/** Runs a tool; mistakes the model can fix come back as tool errors it can read. */
function runTool<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return text(await fn(args));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ...text(message), isError: true };
    }
  };
}

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const timeZoneArg = z.string().optional().describe('IANA time zone of the user, e.g. Europe/Lisbon. Default UTC.');

const setArg = z.object({
  value: z.number().int().min(0).max(100000).describe('Reps, or seconds for a timed exercise'),
  weight_kg: z.number().min(0).max(9999).optional().describe('Barbell: per side. Cable: the number on the stack.'),
  continues: z.boolean().optional().describe('Continues the set before (e.g. a drop set); not counted as a new set'),
  rest_seconds_before: z.number().int().min(0).max(86400).optional().describe('Rest taken before this set'),
});

const itemArg = z.object({
  exercise: z.string().optional().describe('Exercise name (exact, from list_exercises) or id'),
  sets: z.array(setArg).max(100).optional(),
  note: z.string().max(500).optional(),
  break_seconds: z.number().int().min(0).max(86400).optional().describe('Instead of an exercise: a break between exercises'),
});

const MAX_ITEMS = 30; // exercises and breaks in one training
const MAX_ROWS = 100; // sets and rests in one training

const planItemArg = z.object({
  exercise: z.string().describe('Exercise name or id'),
  sets: z.number().int().min(1).max(20).optional(),
  sets_max: z.number().int().min(1).max(20).optional().describe('For a range of sets, e.g. 3-4'),
  value_min: z.number().int().min(0).max(100000).optional().describe('Reps (or seconds), lower end'),
  value_max: z.number().int().min(0).max(100000).optional().describe('Upper end'),
  weight_kg: z.number().min(0).max(9999).optional(),
  note: z.string().max(200).optional(),
});
type PlanItemArg = z.infer<typeof planItemArg>;
type ItemArg = z.infer<typeof itemArg>;

function checkTimes(start: Date, end: Date) {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new UserError('Times must be ISO 8601.');
  if (!(end >= start)) throw new UserError('ended_at must not be before started_at.');
  if (end.getTime() > Date.now() + 15 * 60_000) throw new UserError('ended_at is in the future.');
}

/** Items to add: { kind, exercise_id, break_seconds, note, sets: [row fields] }. */
function trainingItems(cat: Catalog, items: ItemArg[]) {
  const out = items.map(item => {
    if (item.exercise === undefined) {
      if (item.break_seconds === undefined) throw new UserError('Each item needs an exercise or break_seconds.');
      return { kind: 'break', break_seconds: item.break_seconds, sets: [] as Row[] };
    }
    const e = findExercise(cat, item.exercise);
    const sets = (item.sets ?? []).flatMap(s => [
      ...(s.rest_seconds_before ? [{ value: s.rest_seconds_before, is_break: true }] : []),
      { value: s.value, weight_kg: s.weight_kg ?? null, continues: Boolean(s.continues), is_break: false },
    ]);
    return { kind: 'exercise', exercise_id: e.id, note: item.note ?? null, sets };
  });
  if (out.reduce((n, i) => n + i.sets.length, 0) > MAX_ROWS) throw new UserError(`At most ${MAX_ROWS} sets and rests in one training.`);
  return out;
}

/**
 * A batch for sync_training() (0019): the training fields that change (with
 * their values before), the stored rows removed (with their values, so a change
 * made meanwhile in the app is kept as an issue) and the new rows.
 */
function syncBatch(clientId: string, set: Row, before: Row | null, removed: Row | null, items: Row[] | null) {
  const pick = (row: Row, keys: string[]) => Object.fromEntries(keys.map(k => [k, row[k] ?? null]));
  const was = before ? pick(before, Object.keys(set)) : undefined;
  const batch: Row = {
    v: 1, batch_id: crypto.randomUUID(), source: 'ai',
    training: { client_id: clientId, at: new Date().toISOString(), set, ...(was ? { was } : {}) },
    items: [] as Row[], sets: [] as Row[], deleted: [] as Row[],
  };
  const old = (removed?.training_items ?? []) as Row[];
  for (const i of old) for (const s of i.sets ?? []) {
    batch.deleted.push({ client_id: s.client_id, was: pick(s, ['position', 'value', 'weight_kg', 'continues', 'is_break']) });
  }
  for (const i of old) {
    batch.deleted.push({ client_id: i.client_id, was: pick(i, ['position', 'kind', 'exercise_id', 'break_seconds', 'started_at', 'ended_at', 'note']) });
  }
  (items ?? []).forEach((item, k) => {
    const id = crypto.randomUUID();
    const fields: Row = item.kind === 'break'
      ? { position: k + 1, kind: 'break', break_seconds: item.break_seconds }
      : { position: k + 1, kind: 'exercise', exercise_id: item.exercise_id, note: item.note };
    batch.items.push({ client_id: id, set: fields });
    (item.sets as Row[]).forEach((s, j) => batch.sets.push({ client_id: crypto.randomUUID(), item: id, set: { position: j + 1, ...s } }));
  });
  return batch;
}

function findPlan(plans: Map<number, string>, name: string): number {
  const id = [...plans].find(([, n]) => norm(n) === norm(name))?.[0];
  if (id === undefined) throw new UserError(`No plan "${name}". Plans: ${[...plans.values()].join(', ') || 'none'}.`);
  return id;
}

function planItems(cat: Catalog, exercises: PlanItemArg[]) {
  return exercises.map((x, i) => {
    if (x.sets != null && x.sets_max != null && x.sets_max < x.sets) throw new UserError(`${x.exercise}: sets_max is below sets.`);
    if (x.value_min != null && x.value_max != null && x.value_max < x.value_min) throw new UserError(`${x.exercise}: value_max is below value_min.`);
    return {
      position: i + 1, exercise_id: findExercise(cat, x.exercise).id, sets: x.sets ?? null, sets_max: x.sets_max ?? null,
      value_min: x.value_min ?? null, value_max: x.value_max ?? null, weight_kg: x.weight_kg ?? null, note: x.note ?? null,
    };
  });
}

const TRAINING_SELECT = `id, client_id, started_at, ended_at, note, plan_id, archived, training_items(client_id, ${ITEM_COLUMNS}, break_started_at, sets(client_id, ${SET_COLUMNS}))`;

/** One of the user's trainings that the AI may change: not archived, finished. */
async function changeableTraining(db: SupabaseClient, id: number): Promise<Row> {
  const t = must(await db.from('trainings').select(TRAINING_SELECT).eq('id', id).eq('archived', false).maybeSingle()) as Row | null;
  if (!t) throw new UserError(`No training with id ${id}. Use get_trainings for ids.`);
  if (!t.ended_at) throw new UserError('That training is still in progress in the app; change it there.');
  if (!t.client_id) throw new UserError('This training cannot be changed here; change it in the app.');
  return t;
}

export function buildServer(db: SupabaseClient) {
  // Every tool call counts against the user's limits (0017), checked in the database.
  const tool = <A>(fn: (args: A) => Promise<unknown>) => runTool(async (args: A) => {
    must(await db.rpc('ai_call'));
    return fn(args);
  });
  const server = new McpServer({ name: 'reps', title: 'Reps', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  server.registerTool('list_exercises', {
    title: 'List exercises',
    description: 'Exercises in Reps (shared by all users) with category, measure (reps or time) and whether the user marked it a favourite. Filter by text and/or category.',
    inputSchema: {
      search: z.string().optional().describe('Text the name contains (case ignored)'),
      category: z.string().optional().describe('Category name, e.g. Chest'),
    },
    annotations: READ,
  }, tool(async ({ search, category }: { search?: string; category?: string }) => {
    const cat = await catalog(db);
    const categoryId = category ? findCategory(cat, category) : null;
    return {
      categories: cat.categories.map(c => c.name),
      exercises: cat.exercises
        .filter(e => !e.archived && (!search || norm(e.name).includes(norm(search))) && (categoryId === null || e.category_id === categoryId))
        .map(e => ({ id: e.id, name: e.name, category: cat.category.get(e.category_id), measure: e.measure, ...(cat.favourite.has(e.id) ? { favourite: true } : {}) })),
    };
  }));

  server.registerTool('get_trainings', {
    title: 'Get trainings',
    description: 'The user\'s trainings, newest first, with every exercise, set and break. Filter by date and/or exercise (then only that exercise\'s entries are shown, handy for progress).',
    inputSchema: {
      from: z.string().optional().describe('Start date (YYYY-MM-DD) or ISO time, inclusive'),
      to: z.string().optional().describe('End date (YYYY-MM-DD, exclusive) or ISO time'),
      exercise: z.string().optional().describe('Exercise name or id'),
      limit: z.number().int().min(1).max(15).optional().describe('Default 10, at most 15'),
      time_zone: timeZoneArg,
    },
    annotations: READ,
  }, tool(async ({ from, to, exercise, limit = 10, time_zone = 'UTC' }: { from?: string; to?: string; exercise?: string; limit?: number; time_zone?: string }) => {
    checkZone(time_zone);
    const [cat, plans] = await Promise.all([catalog(db), planNames(db)]);
    const only = exercise ? findExercise(cat, exercise) : null;
    const items = `training_items${only ? '!inner' : ''}(${ITEM_COLUMNS}, sets(${SET_COLUMNS}))`;
    let query = db.from('trainings').select(`id, client_id, started_at, ended_at, note, plan_id, ${items}`)
      .eq('archived', false).order('started_at', { ascending: false }).limit(limit);
    if (from) query = query.gte('started_at', toInstant(from, time_zone).toISOString());
    if (to) query = query.lt('started_at', toInstant(to, time_zone).toISOString());
    if (only) query = query.eq('training_items.exercise_id', only.id);
    const rows = (await query.then(must)) as Row[];
    return { trainings: rows.map(t => trainingOut(t, cat, plans)) };
  }));

  server.registerTool('weekly_progress', {
    title: 'Weekly progress',
    description: 'Sets done per category in one week (Monday to Sunday) against the user\'s weekly goals, and the number of trainings counted. A training marked as counting towards the week before counts there instead.',
    inputSchema: {
      week_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Any day of the week (YYYY-MM-DD). Default: this week.'),
      time_zone: timeZoneArg,
    },
    annotations: READ,
  }, tool(async ({ week_of, time_zone = 'UTC' }: { week_of?: string; time_zone?: string }) => {
    checkZone(time_zone);
    const monday = mondayOf(week_of ?? today(time_zone));
    const [cat, goals, rows] = await Promise.all([
      catalog(db),
      db.from('weekly_goals').select('category_id, sets').then(must) as Promise<Row[]>,
      // this week and the next: a training can count towards the week before it (0022)
      db.from('trainings').select(`id, started_at, counts_previous_week, training_items(kind, exercise_id, sets(${SET_COLUMNS}))`).eq('archived', false)
        .gte('started_at', zonedMidnight(monday, time_zone).toISOString())
        .lt('started_at', zonedMidnight(addDays(monday, 14), time_zone).toISOString()).then(must) as Promise<Row[]>,
    ]);
    const nextMonday = zonedMidnight(addDays(monday, 7), time_zone).getTime();
    const counted = rows.filter(t => (new Date(t.started_at).getTime() < nextMonday) !== Boolean(t.counts_previous_week));
    const done = new Map<number, number>();
    for (const item of counted.flatMap(t => t.training_items ?? [])) {
      if (item.kind !== 'exercise') continue;
      const categoryId = cat.exercise.get(item.exercise_id)?.category_id;
      const sets = [...item.sets].sort((a: Row, b: Row) => a.position - b.position);
      done.set(categoryId, (done.get(categoryId) ?? 0) + countSets(sets));
    }
    const goal = new Map(goals.map(g => [g.category_id, g.sets]));
    return {
      week: { from: monday, to: addDays(monday, 6) },
      trainings: counted.length,
      categories: cat.categories
        .filter(c => goal.has(c.id) || done.get(c.id))
        .map(c => ({ category: c.name, sets: done.get(c.id) ?? 0, goal: goal.get(c.id) ?? null })),
    };
  }));

  server.registerTool('list_plans', {
    title: 'List plans',
    description: 'The user\'s training plans with their exercises, set ranges and reps/seconds ranges.',
    inputSchema: {},
    annotations: READ,
  }, tool(async () => {
    const [cat, plans] = await Promise.all([catalog(db), db.from('plans').select(PLAN_COLUMNS).order('name').then(must) as Promise<Row[]>]);
    return {
      plans: plans.map(p => ({
        name: p.name, abbr: p.abbr, ...(p.note ? { note: p.note } : {}),
        exercises: [...p.plan_items].sort((a: Row, b: Row) => a.position - b.position).map((i: Row) => {
          const e = cat.exercise.get(i.exercise_id) ?? {};
          const out: Row = { exercise: e.name, measure: e.measure };
          if (i.sets !== null) out.sets = i.sets_max !== null && i.sets_max !== i.sets ? `${i.sets}-${i.sets_max}` : i.sets;
          if (i.value_min !== null || i.value_max !== null) {
            const range = i.value_max !== null && i.value_max !== i.value_min ? `${i.value_min ?? 0}-${i.value_max}` : i.value_min ?? i.value_max;
            out[e.measure === 'time' ? 'seconds' : 'reps'] = range;
          }
          if (i.weight_kg !== null) out.weight_kg = Number(i.weight_kg);
          if (i.note) out.note = i.note;
          return out;
        }),
      })),
    };
  }));

  async function save(doc: Row, cat: Catalog) {
    const answer = must(await db.rpc('sync_training', { doc })) as Row;
    if (answer.status !== 'saved') throw new UserError('It could not be saved. It was kept as an issue in the app (Settings → Unsaved changes).');
    const [plans, saved] = await Promise.all([planNames(db), db.from('trainings').select(TRAINING_SELECT).eq('id', answer.id).single().then(must)]);
    const out = trainingOut(saved as Row, cat, plans);
    if (answer.issues) out.warning = 'Part of it was changed in the app at the same time; the app shows the differences as issues.';
    return out;
  }

  server.registerTool('log_training', {
    title: 'Log a training',
    description: `Saves a new, finished training. It shows in the app at once. At most ${MAX_ITEMS} exercises and ${MAX_ROWS} sets. To change one already logged, use update_training.`,
    inputSchema: {
      started_at: z.string().datetime({ offset: true }).describe('ISO time, e.g. 2026-12-13T18:30:00+00:00'),
      ended_at: z.string().datetime({ offset: true }),
      items: z.array(itemArg).min(1).max(MAX_ITEMS).describe('Exercises (and optional breaks between them), in order'),
      note: z.string().max(2000).optional(),
      plan: z.string().optional().describe('Name of the plan followed, if any'),
    },
    annotations: WRITE,
  }, tool(async (args: { started_at: string; ended_at: string; items: ItemArg[]; note?: string; plan?: string }) => {
    const start = new Date(args.started_at);
    const end = new Date(args.ended_at);
    checkTimes(start, end);
    const cat = await catalog(db);
    const planId = args.plan ? findPlan(await planNames(db), args.plan) : null;
    const items = trainingItems(cat, args.items);
    const set = { started_at: start.toISOString(), ended_at: end.toISOString(), note: args.note ?? null, plan_id: planId };
    return { saved: await save(syncBatch(crypto.randomUUID(), set, null, null, items), cat) };
  }));

  server.registerTool('update_training', {
    title: 'Update a training',
    description: 'Changes a finished training (id from get_trainings). Give only what changes; items, if given, replace all of its exercises and breaks.',
    inputSchema: {
      training_id: z.number().int(),
      started_at: z.string().datetime({ offset: true }).optional(),
      ended_at: z.string().datetime({ offset: true }).optional(),
      items: z.array(itemArg).min(1).max(MAX_ITEMS).optional().describe('All exercises and breaks, in order (replaces the old ones)'),
      note: z.string().max(2000).optional().describe('Empty to remove the note'),
      plan: z.string().optional().describe('Plan followed; empty for none'),
    },
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
  }, tool(async (args: { training_id: number; started_at?: string; ended_at?: string; items?: ItemArg[]; note?: string; plan?: string }) => {
    const t = await changeableTraining(db, args.training_id);
    const start = new Date(args.started_at ?? t.started_at);
    const end = new Date(args.ended_at ?? t.ended_at);
    checkTimes(start, end);
    const cat = await catalog(db);
    const planId = args.plan === undefined ? t.plan_id : args.plan === '' ? null : findPlan(await planNames(db), args.plan);
    const items = args.items ? trainingItems(cat, args.items) : null;
    const note = args.note === undefined ? t.note : args.note || null;
    // Only what differs is sent; items, if given, replace the stored ones.
    const set: Row = {};
    if (start.getTime() !== new Date(t.started_at).getTime()) set.started_at = start.toISOString();
    if (end.getTime() !== new Date(t.ended_at).getTime()) set.ended_at = end.toISOString();
    if (note !== t.note) set.note = note;
    if (planId !== t.plan_id) set.plan_id = planId;
    return { saved: await save(syncBatch(t.client_id, set, t, items ? t : null, items), cat) };
  }));

  server.registerTool('archive_training', {
    title: 'Archive a training',
    description: 'Hides a finished training from the app and from get_trainings, e.g. a duplicate or a mistake. Ask the user first: there is no tool to bring it back.',
    inputSchema: { training_id: z.number().int() },
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
  }, tool(async ({ training_id }: { training_id: number }) => {
    const t = await changeableTraining(db, training_id);
    const answer = must(await db.rpc('sync_training', { doc: syncBatch(t.client_id, { archived: true }, t, null, null) })) as Row;
    if (answer.status !== 'saved') throw new UserError('It could not be archived. It was kept as an issue in the app.');
    return { archived: { id: t.id, started_at: t.started_at } };
  }));

  server.registerTool('create_plan', {
    title: 'Create a plan',
    description: 'Creates a training plan for the user. Each exercise has a number of sets (or a range) and a reps/seconds range.',
    inputSchema: {
      name: z.string().min(1).max(60),
      abbr: z.string().min(1).max(16).describe('Short label on the training, 1-2 characters, e.g. "A" or an emoji'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      note: z.string().max(1000).optional(),
      exercises: z.array(planItemArg).min(1).max(40),
    },
    annotations: WRITE,
  }, tool(async (args: { name: string; abbr: string; color?: string; note?: string; exercises: PlanItemArg[] }) => {
    const [cat, plans] = await Promise.all([catalog(db), planNames(db)]);
    if ([...plans.values()].some(name => norm(name) === norm(args.name))) throw new UserError(`You already have a plan called "${args.name}".`);
    const items = planItems(cat, args.exercises);
    const plan = must(await db.from('plans').insert({ name: args.name.trim(), abbr: args.abbr, note: args.note ?? null, ...(args.color ? { color: args.color } : {}) })
      .select('id').single()) as Row;
    const result = await db.from('plan_items').insert(items.map(i => ({ ...i, plan_id: plan.id })));
    if (result.error) {
      await db.from('plans').delete().eq('id', plan.id);
      throw new UserError(result.error.message);
    }
    return { created: { name: args.name, exercises: items.length } };
  }));

  server.registerTool('update_plan', {
    title: 'Update a plan',
    description: 'Changes one of the user\'s plans. Give only what changes; exercises, if given, replace all of the plan\'s exercises.',
    inputSchema: {
      plan: z.string().describe('Current name of the plan'),
      name: z.string().min(1).max(60).optional().describe('New name'),
      abbr: z.string().min(1).max(16).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      note: z.string().max(1000).optional().describe('Empty to remove the note'),
      exercises: z.array(planItemArg).min(1).max(40).optional().describe('All exercises, in order (replaces the old ones)'),
    },
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
  }, tool(async (args: { plan: string; name?: string; abbr?: string; color?: string; note?: string; exercises?: PlanItemArg[] }) => {
    const [cat, plans] = await Promise.all([catalog(db), planNames(db)]);
    const id = findPlan(plans, args.plan);
    if (args.name && [...plans].some(([other, n]) => other !== id && norm(n) === norm(args.name!))) {
      throw new UserError(`You already have a plan called "${args.name}".`);
    }
    const items = args.exercises ? planItems(cat, args.exercises) : null; // checked before anything changes
    const fields: Row = {};
    if (args.name) fields.name = args.name.trim();
    if (args.abbr) fields.abbr = args.abbr;
    if (args.color) fields.color = args.color;
    if (args.note !== undefined) fields.note = args.note || null;
    if (!Object.keys(fields).length) fields.name = plans.get(id); // the change is counted on the plan row
    must(await db.from('plans').update(fields).eq('id', id));
    if (items) {
      must(await db.from('plan_items').delete().eq('plan_id', id));
      must(await db.from('plan_items').insert(items.map(i => ({ ...i, plan_id: id }))));
    }
    return { updated: { name: fields.name ?? plans.get(id), ...(items ? { exercises: items.length } : {}) } };
  }));

  server.registerTool('delete_plan', {
    title: 'Delete a plan',
    description: 'Deletes one of the user\'s plans. Trainings that followed it stay, without the plan. Ask the user first.',
    inputSchema: { plan: z.string().describe('Name of the plan') },
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
  }, tool(async ({ plan }: { plan: string }) => {
    const plans = await planNames(db);
    const id = findPlan(plans, plan);
    must(await db.from('plans').delete().eq('id', id));
    return { deleted: plans.get(id) };
  }));

  return server;
}
