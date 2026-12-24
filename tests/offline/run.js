// Offline and bad-connection tests for the app: node run.js [name filter]
// Each test runs the real app against fake-supabase.js and checks what the
// server ends up with. See README.md ("Offline tests").
const assert = require('node:assert/strict');
const { start, AUTH_KEY } = require('./harness');
const { replay } = process.env.REPLAY ? require('./replay') : {};

const tests = [];
const test = (name, fn, options) => tests.push({ name, fn, options });

// ---------------------------------------------------------------------------
// Steps on screen
// ---------------------------------------------------------------------------

const set = (k, i, field) => `input[data-k="${k}"][data-i="${i}"][data-field="${field}"]`;

async function startTraining(h) {
  await h.tap('.nav [data-start], [data-start]');
  await h.page.waitForSelector('[data-act="addExercise"]');
}
async function followPlan(h, id) {
  await h.tap('[data-act="plan"]');
  await h.tap(`[data-plan="${id}"]`);
}
const planAdd = h => h.tap('[data-act="planAdd"]');
async function addExercise(h, name) {
  await h.tap('[data-act="addExercise"]');
  await h.tap(`.sheet .pick button:has-text("${name}")`);
}
async function logSet(h, k, i, reps, kg) {
  await h.type(set(k, i, 'value'), String(reps));
  if (kg !== undefined) await h.type(set(k, i, 'weight'), String(kg));
}
async function finish(h) {
  await h.page.locator(':focus').blur().catch(() => {});
  await h.tap('[data-act="finish"]');
  await h.tap('[data-answer="yes"]');
  await h.page.waitForSelector('.detail-actions');
}
async function newExercise(h, name) {
  await h.page.goto(`${h.url}#/exercises/new`);
  await h.type('[data-field="name"]', name);
  await h.tap('[data-act="save"]');
  await h.page.waitForSelector('a[href="#/exercises/new"]');
}
async function newPlan(h, name, exerciseNames) {
  await h.page.goto(`${h.url}#/plans/new`);
  await h.type('[data-field="name"]', name);
  for (const exercise of exerciseNames) {
    await h.tap('[data-act="addItem"]');
    await h.tap(`.sheet .pick button:has-text("${exercise}")`);
  }
  await h.tap('[data-act="save"]');
  await h.page.waitForSelector('a[href="#/plans/new"]');
}
const label = h => h.page.textContent('[data-sync]');
/** What the app shows for the training on screen: { items, sets }. */
const appTraining = h => h.page.evaluate(async () => {
  const { state } = await import('./js/data/state.js');
  const t = state.trainings[0];
  return { clientId: t.clientId, items: t.items.length, sets: t.items.flatMap(i => i.sets.filter(s => s.value !== null).map(s => [s.value, s.weight])) };
});
const serverTraining = (h, clientId) => h.fake.trainings().find(t => t.client_id === clientId);
const serverSets = t => t.training_items.flatMap(i => i.sets.map(s => [s.value, s.weight_kg === null ? null : Number(s.weight_kg)]));
const sorted = list => [...list].map(x => JSON.stringify(x)).sort();

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('every screen opens', async h => {
  await h.open();
  const routes = ['#/', '#/progress', '#/exercises', '#/exercises/1', '#/exercises/1/edit', '#/exercises/new', '#/progress/1', '#/plans', '#/plans/1', '#/plans/new',
    '#/settings', '#/training', `#/trainings/${h.fake.trainings()[0].id}`, `#/training/${h.fake.trainings()[0].id}`];
  for (const route of routes) {
    await h.page.goto(h.url + route);
    await h.page.waitForTimeout(150);
    const text = await h.page.textContent('#app');
    assert.ok(text.trim().length > 20 && !/not available|not found|Could not load/i.test(text), `${route} shows something`);
  }
}, { fake: { trainings: 3 } });

test('a training with a connection', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  for (let i = 0; i < 3; i++) await logSet(h, 0, i, 8 + i, 40);
  await planAdd(h);
  await logSet(h, 1, 0, 10, 20);
  await finish(h);
  await h.synced();
  const t = h.fake.trainings();
  assert.equal(t.length, 1);
  assert.ok(t[0].ended_at);
  assert.equal(t[0].plan_id, 1);
  assert.equal(serverSets(t[0]).length, 4);
});

test('a break goes on when an exercise is added, and ends with its first set', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Row');
  await logSet(h, 0, 0, 8, 40);
  await h.tap('[data-act="takeBreak"]');
  await h.page.waitForSelector('[data-act="endBreak"]');
  await addExercise(h, 'Squat');
  await h.page.waitForSelector('.ex >> nth=1');
  assert.ok(await h.page.$('.dock [data-act="endBreak"]'), 'the break still runs');
  const items = () => h.page.evaluate(async () => (await import('./js/data/state.js')).state.trainings[0].items);
  const t0 = await items();
  assert.equal(t0[1].breakSeconds, null);
  assert.equal(t0[2].start, null, 'the new exercise waits');
  await logSet(h, 2, 0, 5, 60);
  await h.page.waitForSelector('.dock [data-act="takeBreak"]');
  assert.ok(await h.page.$('.brk .brmin'), 'the break card shows its length');
  const t1 = await items();
  assert.notEqual(t1[1].breakSeconds, null, 'the break ended');
  assert.ok(t1[2].start >= t1[1].breakStartedAt, 'the exercise started with its set');
  // Back to rows during the next break, with a waiting exercise after it: the break is the rest before that set.
  await h.tap('[data-act="takeBreak"]');
  await addExercise(h, 'Row');
  await h.type(set(0, 1, 'value'), '8');          // the break becomes the row above: kg moves down one
  await h.type(set(0, 2, 'weight'), '40');
  await h.page.waitForSelector('.dock [data-act="takeBreak"]');
  const t2 = await items();
  assert.equal(t2.filter(i => i.kind === 'break').length, 1, 'the second break became a rest row');
  assert.equal(t2[0].sets.length, 3);
  assert.ok(t2[0].sets[1].isBreak);
});

test('holding a set number and dragging onto an arrow moves the set', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Row');
  await logSet(h, 0, 0, 10, 40);
  await logSet(h, 0, 1, 8, 45);
  await logSet(h, 0, 2, 6, 50);
  await h.page.locator(':focus').blur().catch(() => {});
  const num = i => h.page.locator(`[data-act="cycle"][data-k="0"][data-i="${i}"]`);
  const ways = [];
  const drag = async (i, dy) => {
    const r = await num(i).boundingBox();
    await h.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await h.page.mouse.down();
    await h.page.waitForSelector('.mover');
    ways.push(await h.page.$$eval('.mover-a', a => a.map(x => x.dataset.by).join()));
    await h.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + dy, { steps: 4 });
    await h.page.mouse.up();
    await h.page.waitForSelector('.mover', { state: 'detached' });
  };
  await drag(1, -40);                              // set 2 onto ▲: it is set 1 now
  const values = () => h.page.evaluate(async () => (await import('./js/data/state.js')).state.trainings[0].items[0].sets.map(s => s.value));
  assert.deepEqual(await values(), [8, 10, 6]);
  await drag(1, 200);                              // let go away from the arrows: nothing moves, and it is no tap
  assert.deepEqual(await values(), [8, 10, 6]);
  assert.equal(await num(1).textContent(), '2', 'still a set, not cycled');
  await drag(0, 40);                               // set 1 onto ▼
  assert.deepEqual(await values(), [10, 8, 6]);
  assert.deepEqual(ways, ['-1,1', '-1,1', '1'], 'set 1 only goes down');
  await h.synced();
  const sets = h.fake.trainings()[0].training_items[0].sets.sort((a, b) => a.position - b.position);
  assert.deepEqual(sets.map(s => s.value), [10, 8, 6]);
  await num(0).click();                            // a tap still changes the row (set 1 → break)
  assert.equal(await h.page.evaluate(async () => (await import('./js/data/state.js')).state.trainings[0].items[0].sets[0].isBreak), true);
});

test('a plan shared with a code is imported by typing the code', async h => {
  await h.open('#/plans');
  await h.page.waitForSelector('a[href="#/plans/new"]');
  // Share a plan (as a picture would): a code, and the copy behind it has no notes.
  const code = await h.page.evaluate(async () => {
    const { state } = await import('./js/data/state.js');
    const { sharePlanCode } = await import('./js/data/plans.js');
    const plan = { ...state.plans[0], note: 'private', items: state.plans[0].items.map(i => ({ ...i, note: 'mine' })) };
    return sharePlanCode(plan);
  });
  assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/);
  const shared = [...h.fake.shares.values()][0];
  assert.equal(shared.note, null);
  assert.ok(shared.items.every(i => i.note === null), 'no notes in the copy');
  const before = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.plans.length);
  // Import plan → type the code (lower case, it is put right) → Import plan.
  await h.tap('[data-act="importPlan"]');
  await h.page.click('.sheet [data-code]');
  await h.page.keyboard.type(code.toLowerCase());
  assert.equal(await h.page.inputValue('.sheet [data-code]'), `${code.slice(0, 4)}-${code.slice(4)}`);
  await h.tap('.sheet [data-import-code]');
  await h.page.waitForSelector('.sheet', { state: 'detached' });
  assert.match(new URL(h.page.url()).hash, /^#\/plans\/-?\d+$/, 'the imported plan opens');
  assert.equal(await h.page.evaluate(async () => (await import('./js/data/state.js')).state.plans.length), before + 1);
  // A wrong code: a message, nothing added.
  await h.page.goto(h.url + '#/plans');
  await h.tap('[data-act="importPlan"]');
  await h.page.fill('.sheet [data-code]', '2222-2222');
  await h.tap('.sheet [data-import-code]');
  await h.page.waitForSelector('.toast:has-text("No plan with this code")');
  await h.synced();
  assert.equal(h.fake.db.plans.length, before + 1);
});

test('editing a finished training: no Done button; an exercise left empty goes when leaving', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  await logSet(h, 0, 0, 8, 40);
  await finish(h);
  await h.synced();
  const id = h.fake.trainings()[0].id;
  await h.page.goto(h.url + `#/training/${id}`);
  await h.page.waitForSelector('[data-act="addExercise"]');
  assert.equal(await h.page.$('[data-act="done"]'), null, 'no Done button');
  await addExercise(h, 'Row');                     // added, but nothing logged
  await h.page.waitForSelector('.ex >> nth=1');
  await h.tap('.nav a[href="#/"]');               // leave by another screen
  await h.page.waitForSelector('.wkg');
  await h.synced();
  const items = h.fake.trainings()[0].training_items.filter(i => i.kind === 'exercise');
  assert.equal(items.length, 1, 'the empty exercise was dropped');
});

test('a finished training counts towards the week before', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  await logSet(h, 0, 0, 8, 40);
  await finish(h);
  await h.synced();
  const t0 = h.fake.trainings()[0];
  assert.equal(Boolean(t0.counts_previous_week), false);
  // The edit screen of the finished training: tick the box.
  await h.page.goto(h.url + `#/training/${t0.id}`);
  await h.page.waitForSelector('input[data-field="prevWeek"]');
  await h.tap('input[data-field="prevWeek"]');
  await h.synced();
  assert.equal(h.fake.trainings()[0].counts_previous_week, true, 'saved on the server');
  // Home: the ↑ on its row, and tapping it shows what it means (without opening the training).
  await h.page.goto(h.url + '#/');
  await h.page.waitForSelector('.pwk');
  await h.tap('.pwk');
  await h.page.waitForSelector('.tip');
  assert.match(await h.page.textContent('.tip'), /previous week/);
  assert.equal(new URL(h.page.url()).hash, '#/', 'still on Home');
  await h.tap('.tip');
  assert.equal(await h.page.$('.tip'), null, 'tapping the bubble closes it');
  // Its sets count in the week before: this week's rings do not have them.
  const counted = await h.page.evaluate(async () => {
    const { goalTrainings } = await import('./js/stats.js');
    const { startOfWeek, addDays } = await import('./js/dates.js');
    const monday = startOfWeek(new Date());
    return [goalTrainings(monday).length, goalTrainings(addDays(monday, -7)).length];
  });
  assert.deepEqual(counted, [0, 1]);
});

test('emptying a set, then tapping the next field: typing goes into that field', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  for (let i = 0; i < 3; i++) await logSet(h, 0, i, 8 + i, 40);
  // Empty set 2 as a person does: tap, delete. Leaving it removes the set.
  for (const field of ['weight', 'value']) {
    await h.page.click(set(0, 1, field));
    await h.page.keyboard.press('Backspace');
  }
  await h.page.click(set(0, 2, 'value')); // set 3 (10 reps), which moves up to row 2
  await h.page.keyboard.type('12');
  assert.equal(await h.page.evaluate(() => document.activeElement?.dataset.field), 'value', 'the tapped field keeps the focus');
  await finish(h);
  await h.synced();
  assert.deepEqual(serverSets(h.fake.trainings()[0]), [[8, 40], [12, 40]]);
});

for (const how of ['running', 'ended', 'ended, after syncing', 'running, the app reopened in between']) {
  test(`a break taken by a new set comes back when that set is emptied (${how})`, async h => {
    await h.open();
    await startTraining(h);
    await followPlan(h, 1);
    await planAdd(h);
    await logSet(h, 0, 0, 8, 40);
    await h.page.locator(':focus').blur().catch(() => {});
    await h.tap('[data-act="takeBreak"]');
    if (how !== 'running') await h.tap('[data-act="endBreak"]');
    if (how.includes('syncing')) await h.synced();
    const breakOf = () => h.page.evaluate(async () => {
      const { state } = await import('./js/data/state.js');
      const t = state.trainings.find(x => x.end === null);
      const b = t.items.at(-1);
      return b.kind === 'break' ? { start: b.breakStartedAt, seconds: b.breakSeconds, rows: t.items[0].sets.length } : null;
    });
    const before = await breakOf();
    assert.ok(before, 'a break at the end');
    await h.page.click(set(0, 1, 'value'));
    await h.page.keyboard.type('9');           // the break becomes a row in the exercise
    if (how.includes('syncing')) await h.synced();
    assert.equal(await breakOf(), null, 'the break is in the exercise now');
    if (how.includes('reopened')) {
      await h.synced();
      await h.page.reload();
      await h.until(() => document.querySelector('[data-act="addExercise"]'), { label: 'training on screen' });
      await h.page.click(set(0, 2, 'value')); // the break row is row 2 now
    }
    await h.page.keyboard.press('Backspace');  // emptied again: the break comes back
    if (how.includes('syncing')) await h.synced();
    const after = await breakOf();
    assert.ok(after, 'the break is back at the end');
    if (how.includes('reopened')) {
      // Rebuilt from the break row: it runs on from its length, so its start is
      // off only by the time the set existed.
      assert.ok(Math.abs(after.start - before.start) < 10_000, `about the same start (${after.start - before.start} ms off)`);
    } else assert.equal(after.start, before.start, 'the same break (same start)');
    assert.equal(after.rows, 1, 'only the first set left in the exercise');
    await h.page.locator(':focus').blur().catch(() => {});
    await h.page.waitForTimeout(100);
    if (how.startsWith('running')) assert.ok(await h.page.$('[data-act="endBreak"]'), 'the break runs on');
    else {
      await h.tap('[data-act="resumeBreak"]');
      assert.ok(await h.page.$('[data-act="endBreak"]'), 'the break was resumed');
    }
    await h.synced();
    const t = h.fake.trainings()[0];
    assert.equal(t.training_items.filter(i => i.kind === 'break').length, 1, 'one break on the server');
  });
}

for (const mode of ['down', 'hang']) {
  test(`a whole training without a connection (${mode})`, async h => {
    await h.open();
    await h.net(mode);
    await startTraining(h);
    await followPlan(h, 1);
    await planAdd(h);
    for (let i = 0; i < 3; i++) await logSet(h, 0, i, 8, 40 + i * 2.5);
    await h.tap('[data-act="takeBreak"]');
    await h.tap('[data-act="endBreak"]');
    await addExercise(h, 'Row');
    await logSet(h, 2, 0, 12, 30);
    await logSet(h, 2, 1, 11, 30);
    await h.page.waitForTimeout(2500);
    assert.match(await label(h), /Not saved yet|Saving…/); // (still trying while a request hangs)
    await finish(h);
    const mine = await appTraining(h);
    assert.equal(h.fake.trainings().length, 0, 'nothing reached the server');
    assert.ok(h.slowest < 1500, `taps answered at once (slowest ${h.slowest} ms)`);
    await h.net('online');
    await h.synced(40_000);
    const t = serverTraining(h, mine.clientId);
    assert.ok(t?.ended_at, 'the finished training is on the server');
    assert.deepEqual(sorted(serverSets(t)), sorted(mine.sets));
  }, { timeout: 90_000 });
}

test('a connection that comes back without telling the phone', async h => {
  await h.open();
  await h.net('down');
  await startTraining(h);
  await addExercise(h, 'Squat');
  await logSet(h, 0, 0, 5, 100);
  await h.page.waitForTimeout(3000);
  await h.net('online', { tell: false }); // no 'online' event: the next retry finds it
  await h.synced(70_000);
  assert.equal(serverSets(h.fake.trainings()[0]).length, 1);
}, { timeout: 100_000 });

test('a flaky connection: lost answers save nothing twice', async h => {
  await h.open();
  await h.net('flaky');
  await startTraining(h);
  await followPlan(h, 1);
  for (let k = 0; k < 3; k++) {
    h.fake.loseNext = '/rpc/sync_training'; // besides the random ones: the next answer to a batch gets lost for sure
    await planAdd(h);
    for (let i = 0; i < 4; i++) {
      await logSet(h, k, i, 6 + i, 50 + k * 5);
      await h.page.waitForTimeout(300);
    }
    await h.type(set(k, 1, 'value'), '99'); // a change to a set already sent
    if (k < 2) await h.page.waitForTimeout(1200);
  }
  await finish(h);
  const mine = await appTraining(h);
  await h.page.waitForTimeout(4000);
  await h.net('online');
  await h.synced(60_000);
  const t = serverTraining(h, mine.clientId);
  assert.deepEqual(sorted(serverSets(t)), sorted(mine.sets), 'the server has exactly the sets on the phone');
  assert.ok(h.fake.calls.some(c => c.lost && c.path.endsWith('/rpc/sync_training')), 'answers to batches were lost on the way');
}, { timeout: 120_000 });

test('a new exercise, favourite and plan without a connection', async h => {
  await h.open();
  await h.net('down');
  await newExercise(h, 'Cable fly');
  const tempId = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.exercises.find(e => e.name === 'Cable fly').id);
  assert.ok(tempId < 0, 'a temporary id until the server makes it');
  await h.page.goto(`${h.url}#/exercises/${tempId}/edit`);
  await h.tap('[data-act="favourite"]');
  await h.page.goto(`${h.url}#/`);
  await startTraining(h);
  await addExercise(h, 'Cable fly');
  await logSet(h, 0, 0, 12, 15);
  await finish(h);
  await newPlan(h, 'Fly day', ['Cable fly', 'Row']);
  const mine = await appTraining(h);
  await h.net('online');
  await h.synced(40_000);
  const made = h.fake.db.exercises.filter(e => e.name === 'Cable fly');
  assert.equal(made.length, 1, 'made once');
  const id = made[0].id;
  assert.ok(h.fake.db.favourites.has(id), 'favourite');
  const t = serverTraining(h, mine.clientId);
  assert.equal(t.training_items[0].exercise_id, id, 'the training uses the real id');
  const plan = h.fake.db.plans.find(p => p.name === 'Fly day');
  assert.deepEqual(plan.items.map(i => i.exercise_id), [id, 3]);
  assert.deepEqual(h.fake.errors, [], 'the server refused nothing (no temporary ids sent)');
  const shown = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.exercises.find(e => e.name === 'Cable fly').id);
  assert.equal(shown, id, 'the app uses the real id too');
}, { timeout: 90_000 });

test('a new exercise with a photo, without a connection', async h => {
  await h.open();
  await h.net('down');
  await h.page.goto(`${h.url}#/exercises/new`);
  await h.type('[data-field="name"]', 'Sled push');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await h.page.setInputFiles('[data-field="photo"]', { name: 'p.png', mimeType: 'image/png', buffer: png });
  await h.page.waitForSelector('.imgbox img');
  await h.tap('[data-act="save"]');
  await h.page.waitForSelector('a[href="#/exercises/new"]');
  assert.ok(await h.page.locator('.pick img').count() >= 1, 'the photo shows before it is uploaded');
  await h.net('online');
  await h.synced();
  const e = h.fake.db.exercises.find(x => x.name === 'Sled push');
  assert.ok(e.image_path?.startsWith(`${e.id}/`), `stored under the real id (${e.image_path})`);
  assert.ok(h.fake.db.images.has(e.image_path), 'uploaded');
  assert.deepEqual(h.fake.errors, []);
});

test('the answer to a new exercise gets lost', async h => {
  await h.open();
  h.fake.loseNext = '/rest/v1/exercises';
  await newExercise(h, 'Ab wheel');
  await h.synced(40_000);
  assert.equal(h.fake.db.exercises.filter(e => e.name === 'Ab wheel').length, 1);
  assert.ok(h.fake.calls.some(c => c.lost));
}, { timeout: 60_000 });

test('the app reloads without a connection mid-training', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Deadlift');
  await logSet(h, 0, 0, 5, 120);
  await h.synced();
  await h.net('down');
  await logSet(h, 0, 1, 5, 125);
  await h.page.waitForTimeout(1500);
  await h.page.reload();
  await h.until(() => document.querySelector('.nav'), { label: 'app open without a connection' });
  assert.ok(!(await h.page.textContent('#app')).includes('Could not load'));
  await h.page.goto(`${h.url}#/training`);
  assert.equal(await h.page.inputValue(set(0, 1, 'weight')), '125', 'the set typed before the reload');
  await logSet(h, 0, 2, 4, 125);
  await h.net('online');
  await h.synced(40_000);
  assert.equal(serverSets(h.fake.trainings()[0]).length, 3);
}, { timeout: 60_000 });

test('opening without a connection shows the newest training', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Bench press');
  await logSet(h, 0, 0, 8, 60);
  await finish(h);
  await h.synced();
  const { clientId } = await appTraining(h);
  await h.net('down');
  await h.page.reload();
  await h.until(() => document.querySelector('.nav'), { label: 'app open without a connection' });
  const shown = await h.page.evaluate(async id => (await import('./js/data/state.js')).state.trainings.some(t => t.clientId === id), clientId);
  assert.ok(shown, 'the training finished before is there');
});

test('plans made, changed and deleted without a connection', async h => {
  await h.open();
  await h.net('down');
  await newPlan(h, 'Push', ['Bench press', 'Shoulder press']);
  const id = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.plans.find(p => p.name === 'Push').id);
  await h.page.goto(`${h.url}#/plans/${id}`);
  await h.type('[data-field="name"]', 'Push day');
  await h.tap('[data-act="save"]');
  await newPlan(h, 'Temp', ['Row']);
  const temp = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.plans.find(p => p.name === 'Temp').id);
  await h.page.goto(`${h.url}#/plans/${temp}`);
  await h.tap('[data-act="delete"]');
  await h.tap('[data-answer="yes"]');
  await h.net('online');
  await h.synced();
  const names = h.fake.db.plans.map(p => p.name).sort();
  assert.deepEqual(names, ['Full body', 'Push day']);
  assert.deepEqual(h.fake.db.plans.find(p => p.name === 'Push day').items.map(i => i.exercise_id), [1, 8]);
});

test('a stylesheet that did not arrive is fetched again', async h => {
  let failed = 0;
  await h.context.route(/css\/components\.css$/, route => (failed++ ? route.fallback() : route.abort('connectionreset')));
  await h.open();
  assert.equal(failed, 1, 'the first download failed');
  await h.until(() => getComputedStyle(document.documentElement).getPropertyValue('--loaded-components').trim(), { label: 'components.css loaded again', timeout: 10_000 });
  const pulse = await h.page.evaluate(() => {
    const el = document.createElement('span');
    el.className = 'pulse';
    document.body.append(el);
    return getComputedStyle(el).animationName;
  });
  assert.equal(pulse, 'pulse', 'its styles apply');
});

test('goals without a connection', async h => {
  await h.open();
  await h.net('down');
  await h.page.goto(`${h.url}#/settings`);
  await h.type('[data-goal="1"]', '12');
  await h.page.locator('[data-goal="1"]').blur();
  await h.net('online');
  await h.synced();
  assert.equal(h.fake.db.goals.get(1), 12);
  assert.equal(await h.page.$('[data-step]'), null, 'no weight step setting any more');
});

test('a refused change waits aside; the rest goes on', async h => {
  await h.open();
  h.fake.refuse = { method: 'POST', path: '/weekly_goals' };
  await h.page.goto(`${h.url}#/settings`);
  await h.type('[data-goal="2"]', '7');
  await h.page.locator('[data-goal="2"]').blur();
  await h.page.goto(`${h.url}#/exercises/5/edit`);
  await h.tap('[data-act="favourite"]');
  await h.until(async () => (await import('./js/data/outbox.js')).failed().length === 1, { label: 'the goal marked as not saved' });
  await h.synced();
  assert.ok(h.fake.db.favourites.has(5), 'the favourite after it was saved');
  await h.page.goto(`${h.url}#/settings`);
  await h.tap('[data-act="issues"]');
  assert.match(await h.page.textContent('.sheet'), /Not saved: weekly goal/);
  await h.tap('.sheet [data-retry]');
  await h.page.waitForSelector('.sheet [data-discard]', { timeout: 10_000 }); // refused again: back in the list
  await h.tap('.sheet [data-discard]');
  assert.equal((await h.status()).failed, 0, 'discarded');
  assert.match(await h.page.textContent('.sheet'), /Nothing left to resolve/);
});

test('opening without a connection after the login token ran out (an hour)', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Squat');
  await logSet(h, 0, 0, 5, 80);
  await h.synced();
  // Tokens last an hour; renewing needs the server. The login itself is fine.
  await h.page.evaluate(key => {
    const s = JSON.parse(localStorage.getItem(key));
    s.expires_at = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem(key, JSON.stringify(s));
  }, AUTH_KEY);
  await h.net('down');
  await h.page.reload();
  await h.page.waitForSelector('.nav, .login', { timeout: 20_000 });
  assert.equal(await h.page.locator('.login').count(), 0, 'not the login screen');
  assert.equal(await h.page.locator('.relogin').count(), 0, 'no "logged out" banner: the login is fine');
  await h.page.goto(`${h.url}#/training`);
  await logSet(h, 0, 1, 5, 85);
  await h.net('online');
  await h.synced(40_000);
  assert.equal(serverSets(h.fake.trainings()[0]).length, 2);
}, { timeout: 70_000 });

test('a load that was asked before a change was saved does not undo it', async h => {
  await h.open();
  h.fake.slowReads = 2500; // the server's answer is read now and arrives late
  await h.page.evaluate(async () => { window.__load = (await import('./js/data/load.js')).refreshFromServer(); });
  await h.page.waitForTimeout(300);
  await h.page.goto(`${h.url}#/plans/1`);
  await h.type('[data-field="name"]', 'Full body B');
  await h.tap('[data-act="save"]');
  await h.synced();
  assert.equal(h.fake.db.plans[0].name, 'Full body B');
  await h.page.evaluate(() => window.__load);
  const shown = await h.page.evaluate(async () => (await import('./js/data/state.js')).state.plans[0].name);
  assert.equal(shown, 'Full body B', 'the old answer did not bring the old name back');
});

test('a plan the database would refuse is not saved', async h => {
  await h.open();
  await h.page.goto(`${h.url}#/plans/1`);
  await h.type('input[data-k="0"][data-field="sets"]', '25');
  await h.tap('[data-act="save"]');
  assert.match(await h.page.textContent('.toast'), /sets must be from 1 to 20/);
  assert.equal((await h.status()).waiting, 0, 'nothing waits to be sent');
});

test('log out with changes not sent yet: they go after the next login', async h => {
  await h.open();
  await h.net('down');
  await startTraining(h);
  await addExercise(h, 'Row');
  await logSet(h, 0, 0, 10, 50);
  await finish(h);
  await h.page.goto(`${h.url}#/settings`);
  await h.tap('[data-act="logOut"]');
  await h.page.waitForSelector('.login');
  const copy = await h.page.evaluate(async () => (await import('./js/data/local.js')).getCache('mirror:69eaa5a4-0000-4000-8000-000000000001'));
  assert.equal(copy, null, 'no copy of the data stays on the phone');
  await h.net('online');
  await h.type('#email', 'tester@example.com');
  await h.tap('form [type="submit"]');
  await h.type('#code', '123456');
  await h.tap('form [type="submit"]');
  await h.page.waitForSelector('.nav');
  await h.synced();
  assert.equal(serverSets(h.fake.trainings()[0]).length, 1, 'the training logged before is on the server');
});

test('the login expires: the app goes on, and syncs after logging in again', async h => {
  await h.open();
  await startTraining(h);
  await addExercise(h, 'Squat');
  await logSet(h, 0, 0, 5, 80);
  await h.synced();
  // The login is gone (e.g. revoked): renewing it fails, and the stored one has expired.
  h.fake.auth = 'revoked';
  await h.page.evaluate(key => {
    const s = JSON.parse(localStorage.getItem(key));
    s.expires_at = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem(key, JSON.stringify(s));
  }, AUTH_KEY);
  await h.page.reload();
  await h.page.waitForSelector('.relogin');
  await h.page.goto(`${h.url}#/training`);
  await h.page.waitForSelector('.relogin');
  await logSet(h, 0, 1, 5, 85);
  await h.page.waitForTimeout(1500);
  assert.equal((await h.status()).trainings, 1, 'the new set waits on the phone');
  await h.tap('[data-relogin]');
  await h.type('#email', 'tester@example.com');
  await h.tap('form [type="submit"]');
  await h.type('#code', '123456');
  await h.tap('form [type="submit"]');
  await h.page.waitForSelector('.nav');
  assert.equal(await h.page.locator('.relogin').count(), 0);
  await h.synced();
  assert.equal(serverSets(h.fake.trainings()[0]).length, 2);
}, { timeout: 60_000 });

test('updating from the version before: its copy on the phone, no connection, a plan changed', async h => {
  // What the app before this version kept on the phone: the server's rows (plans without client ids).
  const f = h.fake.db;
  const rows = [f.profile, f.categories, f.exercises, [...f.favourites].map(exercise_id => ({ exercise_id })), [],
    f.plans.map(({ client_id, items, ...p }) => ({ ...p, plan_items: items })), [], [], []];
  await h.page.goto(`${h.url}manifest.webmanifest`);
  await h.page.evaluate(([userId, rows]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('reps', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('trainings');
      req.result.createObjectStore('cache');
    };
    req.onsuccess = () => {
      const tx = req.result.transaction('cache', 'readwrite');
      tx.objectStore('cache').put({ userId, rows }, 'load');
      tx.oncomplete = () => { req.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), [h.fake.user, rows]);
  await h.net('down');
  await h.open('#/plans/1');
  await h.type('[data-field="name"]', 'Full body A');
  await h.tap('[data-act="save"]');
  await h.net('online');
  await h.synced();
  assert.deepEqual(h.fake.db.plans.map(p => p.name), ['Full body A'], 'the same plan, renamed (not a second one)');
});

// Set OLD_APP to a checkout of the version before (e.g. git worktree add ../old origin/main).
if (process.env.OLD_APP) test('going back to the version before still works with what this one kept', async h => {
  await h.open();
  await h.net('down');
  await startTraining(h);
  await addExercise(h, 'Row');
  await logSet(h, 0, 0, 10, 50);
  await h.page.waitForTimeout(1500);
  const { clientId } = await appTraining(h);
  h.serveFrom(process.env.OLD_APP);
  await h.net('online', { tell: false });
  await h.page.goto(`${h.url}#/training`);
  await h.page.reload();
  await h.page.waitForSelector('.nav');
  assert.equal(await h.page.evaluate(() => import('./js/data/outbox.js').then(() => 'new', () => 'old')), 'old', 'the version before runs');
  assert.equal(await h.page.inputValue(set(0, 0, 'weight')), '50', 'the old version shows the training kept on the phone');
  await logSet(h, 0, 1, 9, 50);
  await h.page.waitForTimeout(2500);
  const t = serverTraining(h, clientId);
  assert.equal(serverSets(t).length, 2, 'and sends it');
  h.errors = h.errors.filter(e => !/outbox|op:/.test(e));
}, { replay: false });

test('a long history stays fast without a connection', async h => {
  await h.page.addInitScript(() => {
    window.__long = [];
    new PerformanceObserver(list => list.getEntries().forEach(e => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
  });
  await h.open();
  await h.net('down');
  await startTraining(h);
  await followPlan(h, 1);
  for (let k = 0; k < 4; k++) {
    await planAdd(h);
    for (let i = 0; i < 4; i++) await logSet(h, k, i, 10, 40);
  }
  await finish(h);
  await h.page.waitForTimeout(2000);
  const long = await h.page.evaluate(() => window.__long.filter(ms => ms > 200));
  assert.deepEqual(long, [], 'no task blocked the screen for more than 200 ms');
  assert.ok(h.slowest < 1000, `slowest tap ${h.slowest} ms`);
}, { fake: { trainings: 150 } });

test('leaving an exercise with unsaved changes asks first', async h => {
  await h.page.goto(`${h.url}#/exercises/new`);
  await h.page.waitForSelector('[data-field="name"]');
  await h.tap('.top a[aria-label="Back"]'); // nothing typed: no question
  await h.page.waitForSelector('a[href="#/exercises/new"]');
  await h.page.goto(`${h.url}#/exercises/new`);
  await h.type('[data-field="name"]', 'Farmer walk');
  await h.tap('.top a[aria-label="Back"]');
  await h.page.waitForSelector('.dlg');
  await h.tap('[data-answer="yes"]');
  await h.page.waitForSelector('a[href="#/exercises/new"]');
  assert.ok(!h.fake.db.exercises.some(e => e.name === 'Farmer walk'));
});

test('a break before going back to an earlier exercise becomes rest in that exercise', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h); // Bench press
  await logSet(h, 0, 0, 8, 40);
  await planAdd(h); // Row
  await logSet(h, 1, 0, 10, 30);
  await h.page.locator(':focus').blur().catch(() => {});
  await h.tap('[data-act="takeBreak"]');
  await h.page.waitForTimeout(1100);
  await h.tap('[data-act="endBreak"]');
  // Back to Bench press: the break is the rest before its set 2 (which then moves down a row)
  await h.type(set(0, 1, 'value'), '8');
  await h.type(set(0, 2, 'weight'), '40');
  await h.page.locator(':focus').blur().catch(() => {});
  await h.synced();
  let t = h.fake.trainings()[0];
  const kinds = t.training_items.sort((a, b) => a.position - b.position).map(i => i.kind);
  assert.deepEqual(kinds, ['exercise', 'exercise'], 'no break card left');
  const bench = t.training_items.find(i => i.exercise_id === 1).sets.sort((a, b) => a.position - b.position);
  assert.deepEqual(bench.map(s => s.is_break), [false, true, false], 'set, rest, set');
  assert.ok(bench[1].value >= 1, 'the rest has the break\'s length');
  // Emptying that set again (reps and kg) puts the break back at the end
  await h.type(set(0, 2, 'weight'), '');
  await h.type(set(0, 2, 'value'), '');
  await h.page.locator(':focus').blur().catch(() => {});
  await h.synced();
  t = h.fake.trainings()[0];
  assert.deepEqual(t.training_items.sort((a, b) => a.position - b.position).map(i => i.kind), ['exercise', 'exercise', 'break']);
  assert.deepEqual(t.training_items.find(i => i.exercise_id === 1).sets.map(s => s.is_break), [false]);
});

test('a break before a new exercise stays a break card', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  await logSet(h, 0, 0, 8, 40);
  await h.page.locator(':focus').blur().catch(() => {});
  await h.tap('[data-act="takeBreak"]');
  await h.tap('[data-act="endBreak"]');
  await planAdd(h); // a new exercise after the break
  await logSet(h, 2, 0, 10, 30);
  await h.page.locator(':focus').blur().catch(() => {});
  await h.synced();
  const t = h.fake.trainings()[0];
  assert.deepEqual(t.training_items.sort((a, b) => a.position - b.position).map(i => i.kind), ['exercise', 'break', 'exercise']);
});

test('the weight dial: ±1 and ±1.25 first, then multiples of 2.5', async h => {
  await h.open();
  await startTraining(h);
  await followPlan(h, 1);
  await planAdd(h);
  await logSet(h, 0, 0, 8, 60);
  await h.page.locator(':focus').blur().catch(() => {});
  const field = set(0, 0, 'weight');
  const box = await h.page.locator(field).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const rows = () => h.page.$$eval('.dial .dial-row', els => els.map(e => e.textContent));
  // A finger (touch events, as on the phone)
  const touch = (type, ty) => h.page.evaluate(([type, sel, x, y]) => {
    const el = document.querySelector(sel);
    const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    const list = type === 'touchend' ? [] : [t];
    el.dispatchEvent(new TouchEvent(type, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }));
  }, [type, field, x, ty]);
  await touch('touchstart', y);
  await h.page.waitForTimeout(450); // hold: the dial opens
  await h.page.waitForSelector('.dial');
  const shown = (await rows()).filter(Boolean);
  for (const v of ['55', '57.5', '58.75', '59', '60', '61', '61.25', '62.5', '65']) assert.ok(shown.includes(v), `${v} in ${shown}`);
  for (let i = 1; i <= 6; i++) await touch('touchmove', y - (i * (3 * 34 + 5)) / 6); // three rows up: 60 → 61 → 61.25 → 62.5
  await touch('touchend', y - 3 * 34 - 5);
  await h.page.waitForTimeout(300);
  assert.equal(await h.page.inputValue(field), '62.5');
});

test("an exercise's progress: a column per training, older ones drawn on the way left, a tap opens the training", async h => {
  await h.open('#/exercises');
  await h.tap('.exl a[href="#/exercises/1"]');
  await h.page.waitForSelector('.exstats .zcol');
  const count = await h.page.evaluate(async () => {
    const { state } = await import('./js/data/state.js');
    return state.trainings.filter(t => t.items.some(i => i.exerciseId === 1 && i.sets.length)).length;
  });
  const columns = () => h.page.$$eval('.exstats a.zcol', c => c.length);
  assert.equal(await columns(), Math.min(20, count));
  // The newest is on screen, on the right; the line goes through a dot of each column.
  assert.ok(await h.page.$eval('.zscroll', s => s.scrollLeft > 0 && s.scrollLeft + s.clientWidth >= s.scrollWidth - 1), 'scrolled to the newest');
  assert.ok(await h.page.isVisible('.zolder'), 'a sign that there is more on the left');
  assert.equal((await h.page.getAttribute('.zline path', 'd')).split('L').length, await columns());
  assert.match(await h.page.textContent('a.zcol >> nth=-1'), /10×40kg/);
  // The breaks between trainings (two days each here), and how long ago the last one was.
  assert.equal(await h.page.textContent('.zgap >> nth=-2'), '2d');
  assert.equal((await h.page.textContent('.ztoday')).trim(), 'Today');
  assert.equal(await h.page.textContent('.zgap >> nth=-1'), '2d', 'the break since the last training, before Today');
  const breaks = await h.page.evaluate(async () => {
    const { breakOf } = await import('./js/ui/exercise-stats.js');
    const at = s => new Date(s).getTime();
    return [['2026-03-02', '2026-03-02'], ['2026-03-02', '2026-03-05'], ['2026-03-02', '2026-03-10'], ['2026-03-02', '2026-03-30'],
      ['2026-01-31', '2026-02-28'], ['2026-01-31', '2026-03-01'], ['2026-01-10', '2026-03-12'], ['2025-02-10', '2026-04-12']]
      .map(([a, b]) => { const x = breakOf(at(a), at(b)); return `${x.text} ${x.step}`; });
  });
  assert.deepEqual(breaks, ['same day ', '3d ', '8d wk', '4wk wk', '4wk wk', '1mo mo', '2mo mo2', '1yr 2mo yr']);
  // All the way left: the rest is drawn.
  for (let i = 0; i < 5; i++) await h.page.$eval('.zscroll', s => { s.scrollLeft = 0; s.dispatchEvent(new Event('scroll')); });
  assert.equal(await columns(), count);
  // On top, the year and quarter of the trainings on screen.
  assert.match(await h.page.textContent('.zq b >> nth=-1'), /^\d{4} Q[1-4]$/);
  // 1 year: a line through each training; a tap shows the nearest one with its sets, the heaviest marked.
  await h.tap('[data-stats-range="year"]');
  await h.page.waitForSelector('.exstats .ychart .yline', { state: 'attached' });
  assert.equal(await h.page.textContent('.exsub'), 'Heaviest set of each training');
  assert.equal((await h.page.getAttribute('.yline', 'd')).split('L').length, count);
  const box = await h.page.locator('.ychart').boundingBox();
  await h.page.mouse.click(box.x + box.width - 8, box.y + 120);
  await h.page.waitForSelector('.yd');
  assert.match(await h.page.textContent('.yd .h b'), /\d{4}$/, 'the date, with the year');
  assert.deepEqual(await h.page.$$eval('.yd b.hi', b => b.map(x => x.textContent)), ['10×40kg']);
  assert.ok(await h.page.$('.yd a[href^="#/trainings/"]'), 'Open');
  await h.tap('[data-stats-range="max"]');
  await h.page.waitForSelector('.exstats .ychart .yline', { state: 'attached' });
  assert.equal(await h.page.$('.yd'), null, 'nothing tapped yet');
  await h.tap('[data-stats-range="trainings"]');
  await h.page.waitForSelector('.exstats .zcol');
  // A training opens its page.
  const href = await h.page.getAttribute('a.zcol >> nth=-1', 'href');
  await h.tap('a.zcol >> nth=-1');
  await h.page.waitForSelector('.detail-actions');
  assert.equal(new URL(h.page.url()).hash, href);
  // Details (and the star) one tap further.
  await h.page.goto(`${h.url}#/exercises/1`);
  await h.tap('.top a[href="#/exercises/1/edit"]');
  await h.page.waitForSelector('[data-act="favourite"]');
}, { fake: { trainings: 30 } });

test("the Trainings view's axis fits the trainings drawn so far, and stays while scrolling", async h => {
  await h.open('#/exercises');
  await h.page.evaluate(async () => { // the ones in the second batch heavier
    const { state } = await import('./js/data/state.js');
    for (const t of state.trainings.slice(20)) for (const item of t.items) if (item.exerciseId === 1) for (const s of item.sets) s.weight = 80;
  });
  await h.tap('.exl a[href="#/exercises/1"]');
  await h.page.waitForSelector('.exstats .zcol');
  const axis = () => h.page.$$eval('.zaxis span', s => s.map(x => Number(x.textContent)));
  const dot = () => h.page.$eval('a.zcol >> nth=-1', c => c.querySelector('.zdot').style.top);
  const first = await axis();
  assert.ok(first.includes(40) && Math.max(...first) < 80, `the first batch: ${first}`);
  // Scrolling through what is drawn changes nothing.
  const at = await dot();
  await h.page.$eval('.zscroll', s => { s.scrollLeft = s.scrollWidth - s.clientWidth - 300; s.dispatchEvent(new Event('scroll')); });
  assert.deepEqual(await axis(), first);
  assert.equal(await dot(), at);
  // The next batch, heavier, widens it.
  for (let i = 0; i < 5; i++) await h.page.$eval('.zscroll', s => { s.scrollLeft = 0; s.dispatchEvent(new Event('scroll')); });
  const both = await axis();
  assert.ok(Math.min(...both) <= 40 && Math.max(...both) >= 80, `both batches: ${both}`);
  const all = await h.page.$$eval('.zdot', d => d.map(x => parseFloat(x.style.top)));
  assert.ok(all.every(top => top >= 14 && top <= 196), `dots inside the plot: ${all}`);
  // and stays, back on the newest.
  await h.page.$eval('.zscroll', s => { s.scrollLeft = s.scrollWidth; s.dispatchEvent(new Event('scroll')); });
  assert.deepEqual(await axis(), both);
}, { fake: { trainings: 30 } });

test('progress over many trainings: a point per week, a tapped week shows its heaviest training, and all of them in Trainings', async h => {
  await h.open('#/exercises/1');
  await h.page.waitForSelector('.exstats .zcol');
  await h.tap('[data-stats-range="max"]');
  await h.page.waitForSelector('.ychart .yline', { state: 'attached' });
  assert.equal(await h.page.textContent('.exsub'), 'Heaviest set per week');
  const box = await h.page.locator('.ychart').boundingBox();
  await h.page.mouse.click(box.x + box.width / 2, box.y + 120);
  await h.page.waitForSelector('.yd .all');
  assert.match(await h.page.textContent('.yd .h b'), /^Week \d+, \d{4}$/);
  const n = Number((await h.page.textContent('.yd .sub')).match(/^(\d+) trainings · the heaviest:$/)[1]);
  assert.ok(n >= 3 && n <= 4, `trainings in a week, two days apart: ${n}`);
  assert.equal((await h.page.textContent('.yd .all')).trim(), `See all ${n} in Trainings`);
  const key = await h.page.getAttribute('.yd .all', 'data-stats-see');
  await h.tap('.yd .all');
  await h.page.waitForSelector('.exstats .zcol');
  assert.equal(await h.page.getAttribute('[data-stats-range="trainings"]', 'class'), 'on');
  const onScreen = await h.page.evaluate(k => {
    const view = document.querySelector('.zscroll').getBoundingClientRect();
    const column = document.querySelector(`a.zcol[data-k="${k}"]`).getBoundingClientRect();
    return column.left >= view.left - 1 && column.right <= view.right + 1;
  }, key);
  assert.ok(onScreen, "the week's last training is on screen");
}, { fake: { trainings: 200 } });

test('changing an exercise shows its progress; a training tapped there closes the sheet', async h => {
  await h.page.goto(`${h.url}#/plans/1`);
  await h.tap('.pitem [data-act="swap"][data-k="0"]');
  await h.page.waitForSelector('.sheet .exstats .zcol');
  await h.tap('.sheet [data-stats-range="max"]');
  await h.page.waitForSelector('.sheet .exstats .ychart .yline', { state: 'attached' });
  await h.tap('.sheet [data-stats-range="trainings"]');
  await h.tap('.sheet a.zcol >> nth=-1');
  await h.page.waitForSelector('.detail-actions');
  assert.equal(await h.page.$('.scrim'), null, 'the sheet closed');
}, { fake: { trainings: 5 } });

test('a plan exercise can be changed from its picture', async h => {
  await h.page.goto(`${h.url}#/plans/1`);
  await h.tap('.pitem [data-act="swap"][data-k="0"]');
  await h.page.waitForSelector('.sheet .swapq');
  await h.tap('.sheet [data-pick="2"]'); // Incline press instead of Bench press
  await h.until(() => document.querySelector('.pitem .name')?.textContent === 'Incline press', { label: 'first exercise changed' });
  await h.tap('[data-act="save"]');
  await h.page.waitForSelector('a[href="#/plans/new"]');
  await h.synced();
  assert.deepEqual(h.fake.db.plans[0].items.map(i => i.exercise_id), [2, 3, 5, 8]);
  assert.equal(h.fake.db.plans[0].items[0].sets, 3, 'its sets stay');
});

test('leaving a plan with unsaved changes asks first', async h => {
  await h.page.goto(`${h.url}#/plans/1`);
  await h.page.waitForSelector('[data-field="name"]');
  // Nothing changed: back goes straight away
  await h.tap('.top a[aria-label="Back"]');
  await h.page.waitForSelector('a[href="#/plans/new"]');
  await h.page.goto(`${h.url}#/plans/1`);
  await h.type('[data-field="name"]', 'Full body B');
  await h.tap('.top a[aria-label="Back"]');
  await h.page.waitForSelector('.dlg');
  await h.tap('[data-answer="no"]'); // Keep editing
  assert.equal(await h.page.inputValue('[data-field="name"]'), 'Full body B');
  await h.tap('.nav a[href="#/exercises"]'); // a tab asks too
  await h.page.waitForSelector('.dlg');
  await h.tap('[data-answer="yes"]'); // Leave
  await h.page.waitForSelector('a[href="#/exercises/new"]');
  await h.page.goto(`${h.url}#/plans/1`);
  assert.equal(await h.page.inputValue('[data-field="name"]'), 'Full body', 'the change was dropped');
  assert.equal(h.fake.db.plans[0].name, 'Full body');
});

// ---------------------------------------------------------------------------
// The watch page (watch.html): the same data code as the phone, its own screens
// ---------------------------------------------------------------------------

/** Opens watch.html at Apple Watch size (45 mm, under the browser's address bar). */
async function openWatch(h) {
  await h.page.setViewportSize({ width: 198, height: 150 });
  await h.page.goto(`${h.url}watch.html`);
}
const watchTap = (h, selector) => h.tap(`#ui ${selector}`);
const watchText = h => h.page.textContent('#ui');

test('watch: a whole training from a plan', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await h.page.waitForSelector('#ui [data-do="log"]');
  assert.match(await watchText(h), /Bench press/);
  assert.match(await watchText(h), /3–4 × 8–10/);

  // Set 1: the plan's 8 reps, + to 9, kg + twice (no plan weight: 1, then 1.25)
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="more"][data-f="reps"]');
  await watchTap(h, '[data-do="more"][data-f="kg"]');
  await watchTap(h, '[data-do="more"][data-f="kg"]');
  await watchTap(h, '[data-do="saveLog"]');
  // A break, then set 2 (prefilled from set 1): the break becomes a rest row
  await watchTap(h, '[data-do="break"]');
  await h.page.waitForTimeout(1100);
  await watchTap(h, '[data-do="endBreak"]');
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]');

  // The Crown (a wheel here) to the next exercise: Row, from "Up next"
  await h.page.mouse.move(100, 40);
  await h.page.mouse.wheel(0, 40);
  await h.until(() => document.querySelector('#ui').textContent.includes('Row'), { label: 'next exercise' });
  await watchTap(h, '[data-do="log"]');
  for (let i = 0; i < 8; i++) await watchTap(h, '[data-do="less"][data-f="reps"]'); // down to empty
  assert.match(await h.page.textContent('#ui [data-field="reps"]'), /–/);
  await watchTap(h, '[data-do="saveLog"]'); // nothing logged
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]'); // 8 reps, no weight

  // To the end page and finish
  for (let i = 0; i < 4; i++) { await h.page.mouse.wheel(0, 40); await h.page.waitForTimeout(400); }
  await h.page.waitForSelector('#ui [data-do="askFinish"]');
  assert.match(await watchText(h), /2\s*exercises/);
  await watchTap(h, '[data-do="askFinish"]');
  await watchTap(h, '[data-do="finish"]');
  await h.page.waitForSelector('#ui [data-do="plans"]');
  await h.synced();

  const t = h.fake.trainings().at(-1);
  assert.ok(t.ended_at, 'finished on the server');
  assert.equal(t.plan_id, 1);
  const items = t.training_items.filter(i => i.kind === 'exercise');
  assert.deepEqual(items.map(i => i.exercise_id), [1, 3]);
  const bench = items[0].sets.sort((a, b) => a.position - b.position).map(s => [s.value, s.weight_kg === null ? null : Number(s.weight_kg), s.is_break]);
  assert.equal(bench.length, 3, 'two sets with a rest row between');
  assert.deepEqual(bench[0], [9, 1.25, false]);
  assert.equal(bench[1][2], true, 'the break became a rest row');
  assert.deepEqual(bench[2], [9, 1.25, false]);
  assert.deepEqual(items[1].sets.map(s => [s.value, s.weight_kg]), [[8, null]]);
});

test('watch: a training without a connection is sent later', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await h.net('down');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]');
  await h.page.waitForSelector('#ui .dot.wait'); // amber: not sent yet
  await h.page.waitForTimeout(500); // (the watch writes its copy right away; a reload in the same instant could miss it)
  // The page is closed and opened again, still without a connection
  await h.page.reload();
  await h.page.waitForSelector('#ui [data-do="log"]');
  assert.equal(h.fake.trainings().length, 0);
  await h.net('online');
  await h.synced();
  const t = h.fake.trainings().at(-1);
  assert.deepEqual(t.training_items[0].sets.map(s => s.value), [8]);
  await h.page.waitForSelector('#ui .dot:not(.wait)');
});

test('watch: a training started on the phone shows up, and finishing it there ends it', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  const cid = '22222222-2222-4222-8222-222222222222';
  const doc = (set, n) => ({ v: 1, batch_id: `33333333-3333-4333-8333-33333333333${n}`, source: 'phone', training: { client_id: cid, at: new Date().toISOString(), set }, items: [], sets: [], deleted: [] });
  h.fake.sync(doc({ started_at: new Date().toISOString(), ended_at: null, plan_id: 1, note: null, archived: false }, 1));
  await h.page.waitForSelector('#ui [data-do="log"]', { timeout: 15_000 }); // the next check (every 10 s) finds it
  assert.match(await watchText(h), /Bench press/);
  h.fake.sync(doc({ ended_at: new Date().toISOString() }, 2));
  await h.page.waitForSelector('#ui [data-do="pick"]', { timeout: 15_000 });
}, { timeout: 40_000 });

test('watch: a set that continues the one before (made on the phone) is no set of its own', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  const cid = '44444444-4444-4444-8444-444444444444', item = '55555555-5555-4555-8555-555555555555';
  const set = (n, value, continues) => ({ client_id: `6666666${n}-6666-4666-8666-666666666666`, item, set: { position: n, value, weight_kg: 20, continues, is_break: false } });
  h.fake.sync({
    v: 1, batch_id: '77777777-7777-4777-8777-777777777777', source: 'phone',
    training: { client_id: cid, at: new Date().toISOString(), set: { started_at: new Date().toISOString(), ended_at: null, plan_id: null, note: null, archived: false } },
    items: [{ client_id: item, set: { position: 1, kind: 'exercise', exercise_id: 1, note: null, started_at: new Date().toISOString(), ended_at: null } }],
    sets: [set(1, 8, false), set(2, 3, true), set(3, 8, false)],
    deleted: [],
  });
  await h.page.waitForSelector('#ui [data-do="log"]', { timeout: 15_000 });
  assert.equal(await h.page.locator('#ui .sets i.f').count(), 2, 'two filled dots, not three');
  for (let i = 0; i < 2; i++) { await h.page.mouse.move(100, 40); await h.page.mouse.wheel(0, 40); await h.page.waitForTimeout(400); }
  await h.page.waitForSelector('#ui [data-do="askFinish"]');
  assert.match(await watchText(h), /2\s*sets/);
}, { timeout: 40_000 });

test('watch: works in a browser without WebSockets (the Apple Watch)', async h => {
  await h.context.addInitScript(() => { delete window.WebSocket; });
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]');
  await h.synced();
  assert.deepEqual(h.fake.trainings().at(-1).training_items[0].sets.map(s => s.value), [8]);
});

test('watch: opening with an old copy of a training finished meanwhile on the phone', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]');
  await h.synced();
  await h.page.waitForTimeout(500);
  // Finished on the phone while the watch page was closed
  const cid = h.fake.trainings().at(-1).client_id;
  h.fake.sync({ v: 1, batch_id: '44444444-4444-4444-8444-444444444444', source: 'phone', training: { client_id: cid, at: new Date().toISOString(), set: { ended_at: new Date().toISOString() } }, items: [], sets: [], deleted: [] });
  // A slow connection: the full reload of all trainings does not come back
  await h.context.route(url => url.pathname.endsWith('/rest/v1/trainings') && url.search.includes('order=started_at'), () => new Promise(() => {}));
  await h.page.reload();
  await h.page.waitForSelector('#ui [data-do="pick"]', { timeout: 8000 }); // back to the plans quickly anyway
});

test('watch: chin-ups, lateral raise, break, chin-ups again: the break is rest between the chin-ups', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]'); // Bench press, set 1
  await h.page.mouse.move(100, 40);
  await h.page.mouse.wheel(0, 40); // next: Row
  await h.until(() => document.querySelector('#ui').textContent.includes('Row'), { label: 'Row' });
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]'); // Row, set 1
  await watchTap(h, '[data-do="break"]');
  await h.page.waitForTimeout(1100);
  await watchTap(h, '[data-do="endBreak"]');
  await h.page.waitForTimeout(400);
  await h.page.mouse.wheel(0, -40); // back to Bench press
  await h.until(() => document.querySelector('#ui').textContent.includes('Bench press'), { label: 'Bench press' });
  await watchTap(h, '[data-do="log"]');
  await watchTap(h, '[data-do="saveLog"]'); // Bench press, set 2
  await h.synced();
  const t = h.fake.trainings().at(-1);
  assert.deepEqual(t.training_items.sort((a, b) => a.position - b.position).map(i => i.kind), ['exercise', 'exercise']);
  const bench = t.training_items.find(i => i.exercise_id === 1).sets.sort((a, b) => a.position - b.position);
  assert.deepEqual(bench.map(s => s.is_break), [false, true, false]);
});

test('watch: the wake log records waking, opens by holding a finger, and never moves the page', async h => {
  await openWatch(h);
  await h.page.waitForSelector('#ui [data-do="pick"]');
  await watchTap(h, '[data-do="pick"][data-id="1"]');
  await watchTap(h, '[data-do="start"]');
  await h.page.waitForSelector('#ui [data-do="log"]');
  const y = await h.page.evaluate(() => scrollY);
  // Waking: the page shows again and gets focus
  await h.page.waitForTimeout(1600); // (not the same waking as opening)
  await h.page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow')); dispatchEvent(new Event('focus')); });
  await h.page.waitForTimeout(1200);
  assert.equal(await h.page.evaluate(() => scrollY), y, 'the log does not scroll the page');
  // Hold a finger still for a second
  const touch = type => h.page.evaluate(type => {
    const el = document.querySelector('#ui .name') ?? document.querySelector('#ui');
    const t = new Touch({ identifier: 1, target: el, clientX: 100, clientY: 60 });
    el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true }));
  }, type);
  await touch('touchstart');
  await h.page.waitForSelector('#ui .wake', { timeout: 3000 });
  await touch('touchend');
  await h.page.waitForTimeout(100); // (the finger's release is no tap)
  const text = await watchText(h);
  assert.match(text, /pageshow · y\d+ h150 /);
  assert.match(text, /frame \+\d+ms/);
  assert.match(text, /layer back[^]*rebuild screen layer \(woke\)/, 'woken: the screen layer was rebuilt (newest first)');
  assert.match(text, /rebuild screen layer \(opened\)/, 'and after opening, when the page was put in the middle');
  assert.match(text, /tap \d+,\d+ on pick 1/, 'taps are logged');
  assert.equal(await h.page.evaluate(() => document.getElementById('ui').style.transform), '', 'and given back');
  assert.match(text, /log opened/);
  await watchTap(h, '[data-do="wakeBlack"]');
  assert.match(await watchText(h), /marked: the screen was black/);
  await watchTap(h, '[data-do="wakeBack"]');
  await h.page.waitForSelector('#ui [data-do="log"]');
  assert.match(await watchText(h), /Bench press/);
  // Kept on the watch
  await h.page.waitForTimeout(700);
  assert.match(await h.page.evaluate(() => localStorage.getItem('reps.watch.wake') ?? ''), /marked/);
});

test('watch: connecting with a code', async h => {
  let polls = 0;
  await h.context.route(/functions\/v1\/watch/, async route => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    const { session, USER } = require('./fake-supabase');
    if (body.action === 'start') {
      assert.equal(body.name, 'Apple Watch');
      return route.fulfill({ json: { id: '11111111-1111-4111-8111-111111111111', code: '482913', expires_in: 600 } });
    }
    polls++;
    if (polls < 2) return route.fulfill({ json: { status: 'waiting' } });
    const s = session(USER);
    return route.fulfill({ json: { status: 'allowed', access_token: s.access_token, refresh_token: s.refresh_token, expires_in: 3600 } });
  });
  await h.page.goto(h.url); // no login on this watch yet
  await h.page.evaluate(key => { sessionStorage.setItem('no-session', '1'); localStorage.removeItem(key); }, AUTH_KEY);
  await openWatch(h);
  await watchTap(h, '[data-do="pairStart"]');
  await h.until(() => document.querySelector('#ui .code')?.textContent, { label: 'code shown' });
  assert.equal((await h.page.textContent('#ui .code')).replace(/\s/g, ''), '482913');
  await h.page.waitForSelector('#ui [data-do="pick"]', { timeout: 15_000 }); // allowed: the plans load
}, { timeout: 30_000 });

// ---------------------------------------------------------------------------

(async () => {
  const filter = process.argv[2] ?? '';
  let failed = 0;
  for (const t of tests.filter(x => x.name.includes(filter))) {
    const h = await start(t.options?.fake);
    const t0 = Date.now();
    try {
      await Promise.race([t.fn(h), new Promise((_, reject) => setTimeout(() => reject(new Error('test timed out')), t.options?.timeout ?? 45_000))]);
      const errors = h.errors.filter(e => !/WebSocket/.test(e));
      assert.deepEqual(errors, [], 'no errors in the page');
      // The same requests through the real database must give the same result.
      const replayed = replay && !t.options?.fake?.trainings && t.options?.replay !== false ? ` · real database: ${replay(h.fake, t.name)} changes, same result` : '';
      console.log(`PASS ${t.name} (${((Date.now() - t0) / 1000).toFixed(1)} s)${replayed}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${t.name}\n  ${error.message.split('\n').join('\n  ')}`);
      await h.page.screenshot({ path: `${__dirname}/fail-${t.name.replace(/\W+/g, '-')}.png` }).catch(() => {});
    } finally {
      await h.close();
    }
  }
  console.log(failed ? `${failed} FAILED` : 'ALL OFFLINE TESTS PASSED');
  process.exit(failed ? 1 : 0);
})();
