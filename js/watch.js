// Reps on a smart watch's browser (watch.html), made for the Apple Watch.
//
// It uses the phone app's own data code: trainings are changed with
// data/trainings.js (the same break and rest rules), kept on the watch and sent
// with data/sync.js (the same batches, offline queue and retries), and loaded
// with data/load.js. Only the screens are its own.
//
// Connecting: the watch asks the `watch` Edge Function for a 6-digit code, the
// user allows it in Reps on the phone (Settings → Smart watches → Add Apple Watch),
// and the watch gets its own login of that user, which supabase-js keeps and
// renews like on the phone.
import { db, hasWebSocket } from './supabase.js';
import { state, resetState, currentTraining, exerciseById, planById } from './data/state.js';
import { openLocal, refreshFromServer } from './data/load.js';
import {
  startTraining, setTrainingPlan, addExercise, addSet, saveSet, takeBreakAsRest, startBreak, endBreaks,
  resumeBreak, lastEndedBreak, isRunningBreak, loggedSets, setNumbers, finishTraining, archiveTraining,
} from './data/trainings.js';
import { remainingItems } from './data/plans.js';
import { busy, onRemote, revised, setSource } from './data/sync.js';
import { setPaused } from './data/net.js';
import { checkRunning, listen, stop } from './data/live.js';
import { kgDown, kgUp, stepDown, stepUp } from './steps.js';
import { log } from './data/diag.js';
import { icon } from './icons.js';
import { note, onWake, wakeLines } from './wake.js';

setSource('apple-watch');

// What this watch keeps between visits (localStorage). If Connect shows again
// after a login, this says whether the watch forgot everything (its storage
// was wiped when the page closed) or only the login ended.
const MEMO = 'reps.watch.memo';
const memo = (() => {
  let m = null;
  try { m = JSON.parse(localStorage.getItem(MEMO)); } catch { /* none */ }
  m = { opens: 0, connectedAt: null, ...(m ?? {}) };
  m.opens++;
  try { localStorage.setItem(MEMO, JSON.stringify(m)); } catch { /* private */ }
  return m;
})();
function remember(fields) {
  Object.assign(memo, fields);
  try { localStorage.setItem(MEMO, JSON.stringify(memo)); } catch { /* private */ }
}
/** Why the Connect screen shows, when it is not the first time. */
function whyConnect() {
  if (memo.connectedAt) return 'The login on this watch ended.';
  if (memo.opens <= 1) return 'New on this watch.';
  return `Opened ${memo.opens}× here, never connected.`;
}

// Room for the Crown to scroll (see "Crown and swipes"), added only now: if the
// app does not start, the page stays one screen.
const room = document.createElement('div');
room.id = 'room';
document.body.prepend(room);

const { supabaseUrl, supabaseKey } = window.REPS_CONFIG;
const FUNCTION = `${supabaseUrl}/functions/v1/watch`;
const TIME_STEP = 15; // seconds, as on the phone's dial
const POLL_MS = 10_000; // in case Realtime does not reach the watch
const ui = document.getElementById('ui');

// What the screen shows right now (the data itself is in `state`).
const view = {
  screen: 'loading', // loading | pair | plans | confirm | training | log | finish | done | error | wake
  back: 'plans', // the screen to return to from the wake log
  pick: null, // plan id chosen, before Start
  at: 0, // position in the training's exercise list
  key: null, // that entry, so it stays put when the list changes
  sel: 'reps', reps: null, kg: null, // the set being logged
  pair: null, // { id, code, status }
  message: '',
  listTop: 0,
};

// ------------------------------------------------------------------ format
const pad = n => String(n).padStart(2, '0');
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const range = (a, b) => (a != null && b != null && b !== a ? `${a}–${b}` : `${a ?? b ?? ''}`);
const isTimed = exerciseId => exerciseById(exerciseId)?.measure === 'time';
const fmtValue = (v, timed) => (timed ? (v >= 60 ? `${Math.floor(v / 60)}:${pad(v % 60)}` : `${v} s`) : String(v));

function target(t, timed) {
  if (!t) return '';
  const sets = range(t.sets, t.setsMax);
  const value = t.min != null || t.max != null ? `${range(t.min, t.max)}${timed ? ' s' : ''}` : '';
  const head = sets && value ? `${sets} × ${value}` : sets ? `${sets} sets` : value;
  return [head, t.weight != null ? `${t.weight} kg` : ''].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ the training
const training = () => currentTraining();
const planItem = (plan, exerciseId) => plan?.items.find(p => p.exerciseId === exerciseId) ?? null;

/** The phone's list: exercises already in the training, then the plan's "Up next". */
function entries(t) {
  const plan = planById(t.planId);
  const done = t.items.filter(i => i.kind === 'exercise').map(item => ({
    key: item.clientId, item, exerciseId: item.exerciseId, target: planItem(plan, item.exerciseId),
  }));
  const next = plan ? remainingItems(plan, t).map((p, n) => ({ key: `next:${p.exerciseId}:${n}`, item: null, exerciseId: p.exerciseId, target: p })) : [];
  return [...done, ...next];
}

/** Keeps the screen on the same exercise when the list changes (a set logged, news from the phone). */
function place(list) {
  const k = view.key ? list.findIndex(e => e.key === view.key) : -1;
  if (k >= 0) view.at = k;
  view.at = Math.max(0, Math.min(view.at, list.length)); // list.length: the end page
  view.key = list[view.at]?.key ?? 'end';
}

const runningBreak = t => t.items.find(isRunningBreak) ?? null;
const volume = t => t.items.reduce((sum, i) => sum + (isTimed(i.exerciseId) ? 0 : loggedSets(i).reduce((s, x) => s + x.value * (x.weight ?? 0), 0)), 0);
/** Sets as the phone counts them: a set that continues the one before is part of it. */
const fullSets = item => setNumbers(loggedSets(item)).filter(n => n !== null).length;
const setCount = t => t.items.reduce((n, i) => n + (i.kind === 'exercise' ? fullSets(i) : 0), 0);
const exerciseCount = t => t.items.filter(i => i.kind === 'exercise' && loggedSets(i).length).length;
const fmtVolume = kg => (kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg)} kg`);

// ------------------------------------------------------------------ screens
const center = (gap, html) => `<div class="center" style="display:flex;flex-direction:column;gap:${gap}em">${html}</div>`;

const screens = {
  loading: () => center(0.4, `<div class="muted">${esc(view.message || 'Loading…')}</div>`),

  error: () => center(0.5, `<div class="muted" style="font-size:.85em">${esc(view.message)}</div>
    <div class="row"><button class="go" data-do="retry">Try again</button></div>`),

  pair: () => {
    const p = view.pair;
    if (!p) return center(0.5, `<div class="title">Reps</div><div class="muted" style="font-size:.7em">${esc(whyConnect())}</div><div class="row"><button class="go" data-do="pairStart">Connect</button></div>`);
    if (p.status === 'denied' || p.status === 'expired') {
      return center(0.5, `<div class="muted" style="font-size:.85em">${p.status === 'denied' ? 'Not allowed on the phone.' : 'The code ran out.'}</div>
        <div class="row"><button class="go" data-do="pairStart">New code</button></div>`);
    }
    return center(0.3, `<div class="muted" style="font-size:.8em">Phone: Reps → Settings → Add Apple Watch</div>
      <div class="code">${esc(p.code.slice(0, 3))} ${esc(p.code.slice(3))}</div>
      <div class="muted" style="font-size:.75em">${esc(view.message || 'Waiting for the phone…')}</div>`);
  },

  plans: () => {
    const plans = state.plans;
    if (!plans.length) return center(0.4, '<div class="muted">No plans yet. Make one in Reps on the phone.</div>');
    return `<div class="list" id="list">
      ${plans.map(p => `
        <div class="plan" data-do="pick" data-id="${p.id}">
          <div class="tile" style="background:${esc(p.color)}">${esc(p.abbr || '?')}</div>
          <div><div class="n">${esc(p.name)}</div><div class="c muted">${p.items.length} exercise${p.items.length === 1 ? '' : 's'}</div></div>
        </div>`).join('')}
    </div>`;
  },

  confirm: () => {
    const p = planById(view.pick);
    if (!p) return screens.plans();
    return center(0.7, `
      <div class="row" style="justify-content:center">
        <div class="tile" style="background:${esc(p.color)}">${esc(p.abbr || '?')}</div>
        <div style="text-align:left"><div class="title">${esc(p.name)}</div><div class="muted" style="font-size:.85em">${p.items.length} exercises</div></div>
      </div>
      <div class="row"><button data-do="plans">Back</button><button class="go" data-do="start">Start</button></div>`);
  },

  training: () => {
    const t = training();
    const list = entries(t);
    place(list);
    const dot = `<span class="dot${busy(t) ? ' wait' : ''}"></span>`;
    const head = `<div class="head"><span id="elapsed">${clock(Date.now() - t.start)}</span> · ${view.at >= list.length ? 'End' : `${view.at + 1} / ${list.length}`}${dot}</div>`;
    if (view.at >= list.length) {
      return `${head}
        <div class="stats"><div><b>${exerciseCount(t)}</b><span>exercises</span></div><div><b>${setCount(t)}</b><span>sets</span></div><div><b>${fmtVolume(volume(t))}</b><span>volume</span></div></div>
        <div class="row"><button data-do="wake">Wake log</button><button class="go" data-do="askFinish">Finish</button></div>`;
    }
    const e = list[view.at];
    const name = exerciseById(e.exerciseId)?.name ?? 'Exercise';
    const timed = isTimed(e.exerciseId);
    const logged = e.item ? fullSets(e.item) : 0;
    const planned = Math.max(e.target?.sets ?? 0, logged);
    const dots = [];
    for (let i = 0; i < Math.max(planned, e.target?.setsMax ?? 0); i++) dots.push(`<i class="${i < logged ? 'f' : i < planned ? '' : 'o'}"></i>`);
    const brk = runningBreak(t);
    const buttons = brk
      ? `<div class="timer">${icon('pause', 16)}<span id="breakTime">${clock(Date.now() - brk.breakStartedAt)}</span></div><button class="go" data-do="endBreak">Resume</button>`
      : '<button class="go" data-do="log">Log</button><button data-do="break">Break</button>';
    return `${head}
      <div class="ex">
        <div class="name${name.length > 18 ? ' long' : ''}">${esc(name)}</div>
        <div class="target">${esc(target(e.target, timed))}</div>
        <div class="sets">${dots.join('')}</div>
      </div>
      <div class="row">${buttons}</div>`;
  },

  log: () => {
    const e = entries(training())[view.at];
    const timed = isTimed(e.exerciseId);
    const show = (f, v) => (v === null ? '–' : f === 'reps' && timed ? fmtValue(v, true) : String(v));
    const stepper = (f, v, u) => `
      <div class="stp">
        <button data-do="less" data-f="${f}" aria-label="Less">−</button>
        <div class="fld${view.sel === f ? ' sel' : ''}" data-field="${f}"><b>${show(f, v)}</b><span>${u}</span></div>
        <button data-do="more" data-f="${f}" aria-label="More">+</button>
      </div>`;
    return `${stepper('reps', view.reps, timed ? '' : 'reps')}
      ${timed ? '' : stepper('kg', view.kg, 'kg')}
      <div class="row"><button data-do="cancelLog">✕</button><button class="go" data-do="saveLog">✓</button></div>`;
  },

  finish: () => {
    const nothing = setCount(training()) === 0;
    return center(0.8, `<div class="title">${nothing ? 'Discard training?' : 'Finish training?'}</div>
      ${nothing ? '<div class="muted" style="font-size:.8em">Nothing was logged.</div>' : ''}
      <div class="row"><button data-do="toTraining">Back</button><button class="go" data-do="finish">${nothing ? 'Discard' : 'Finish'}</button></div>`);
  },

  // The wake log (js/wake.js), newest first. Opened by holding a finger on the
  // screen for a second, or with "Wake log" on a training's end page.
  wake: () => `<div class="list wake" id="list">${wakeLines().map(l => `<div>${esc(l)}</div>`).join('')}</div>
    <div class="row"><button data-do="wakeBack">Back</button><button data-do="wakeBlack">Was black</button></div>`,

  done: () => center(0.5, `<div class="title" style="color:var(--accent)">${esc(view.message)}</div>
    <div class="row"><button class="go" data-do="plans">OK</button></div>`),
};

function render() {
  try {
    draw();
  } catch (error) {
    log('watch', `screen ${view.screen}: ${error.message}`);
    ui.innerHTML = `<div class="pg"><div class="center" style="font-size:11px;font-weight:500">Error on ${esc(view.screen)}: ${esc(error.message)}</div></div>`;
  }
}

function draw() {
  // A running training always shows (also one started on the phone).
  if (state.loaded && training() && ['plans', 'confirm', 'done'].includes(view.screen)) view.screen = 'training';
  if (['training', 'log', 'finish'].includes(view.screen) && !training()) view.screen = 'plans';
  if (view.screen === 'plans') view.listTop = document.getElementById('list')?.scrollTop ?? view.listTop;
  if (view.screen !== 'loading') window.__watchStarted = 'ok'; // (watch.html stops watching start-up)
  const bar = view.screen === 'training';
  ui.innerHTML = `<div class="pg${bar ? ' bar' : ''}">${screens[view.screen]()}</div>${bar ? positionBar() : ''}`;
  if (view.screen === 'plans') {
    const list = document.getElementById('list');
    if (list) list.scrollTop = view.listTop;
  }
}

/** Right edge, full height: one segment per exercise and a short one for the end page. */
function positionBar() {
  const n = entries(training()).length;
  let html = '';
  for (let i = 0; i < n; i++) html += `<i class="${i === view.at ? 'on' : ''}"></i>`;
  return `<div class="pager">${html}<i class="end${view.at >= n ? ' on' : ''}"></i></div>`;
}

// Clocks tick in place.
setInterval(() => {
  const t = state.loaded ? training() : null;
  if (!t || view.screen !== 'training') return;
  const e = document.getElementById('elapsed');
  if (e) e.textContent = clock(Date.now() - t.start);
  const b = document.getElementById('breakTime');
  const brk = runningBreak(t);
  if (b && brk) b.textContent = clock(Date.now() - brk.breakStartedAt);
}, 1000);

// ------------------------------------------------------------------ actions
const actions = {
  retry() { boot(); },
  pairStart() { pairStart(); },
  pick(el) { view.pick = Number(el.dataset.id); view.screen = 'confirm'; },
  plans() { view.screen = 'plans'; },
  start() {
    const t = startTraining();
    setTrainingPlan(t, view.pick);
    view.at = 0;
    view.key = null;
    view.screen = 'training';
  },
  toTraining() { view.screen = 'training'; },
  log() {
    const t = training();
    const e = entries(t)[view.at];
    // Prefill: the last set of this exercise, else the plan's target
    const last = e.item ? loggedSets(e.item).at(-1) : null;
    view.reps = last ? last.value : e.target?.min ?? e.target?.max ?? null;
    view.kg = isTimed(e.exerciseId) ? null : last ? last.weight : e.target?.weight ?? null;
    view.sel = 'reps';
    view.screen = 'log';
  },
  cancelLog() { view.screen = 'training'; },
  saveLog() {
    view.screen = 'training';
    if (view.reps === null) return; // no reps or seconds: nothing to log, like an empty row on the phone
    const t = training();
    const e = entries(t)[view.at];
    const item = e.item ?? addExercise(t, e.exerciseId); // an "Up next" exercise joins the training
    const set = addSet(item);
    set.value = view.reps;
    set.weight = isTimed(e.exerciseId) ? null : view.kg;
    takeBreakAsRest(t, item, set); // a set right before the last break turns it into a rest row
    saveSet(item);
    view.key = item.clientId; // stay on it (it may have moved up from "Up next")
  },
  less(el) { view.sel = el.dataset.f; step(-1); },
  more(el) { view.sel = el.dataset.f; step(1); },
  break() {
    // Break again with no set in between resumes the last break.
    const t = training();
    if (lastEndedBreak(t)) resumeBreak(t);
    else startBreak(t);
  },
  endBreak() { endBreaks(training()); },
  askFinish() { view.screen = 'finish'; },
  finish() {
    const t = training();
    const sets = setCount(t), n = exerciseCount(t);
    if (!sets) {
      archiveTraining(t);
      view.message = 'Discarded';
    } else {
      finishTraining(t, Date.now());
      view.message = `Saved: ${n} exercise${n === 1 ? '' : 's'}, ${sets} set${sets === 1 ? '' : 's'}`;
    }
    view.screen = 'done';
  },
  wake() { openWake(); },
  wakeBack() { view.screen = view.back; },
  wakeBlack() { note('--- marked: the screen was black', false); },
  none() {},
};

function openWake() {
  if (view.screen === 'wake') return;
  note('log opened', false);
  view.back = view.screen;
  view.screen = 'wake';
}

let swiped = false;
ui.addEventListener('click', e => {
  if (swiped) { swiped = false; return; }
  const field = e.target.closest('[data-field]');
  if (field) { view.sel = field.dataset.field; render(); return; }
  const el = e.target.closest('[data-do]');
  if (!el || !actions[el.dataset.do]) return;
  if (view.screen === 'plans') view.listTop = document.getElementById('list')?.scrollTop ?? 0;
  try {
    actions[el.dataset.do](el);
  } catch (error) {
    log('watch', `${el.dataset.do}: ${error.message}`);
  }
  render();
});

// The watch can show the fixed screen out of date: black after waking (see
// js/wake.js), or still where it was before the page was put in the middle on
// opening (an empty band at the top, taps landing on something else). The page
// itself is right; it is drawn again once something on it really changes. So
// the screen gets its own layer for a moment, then loses it again: a real
// change, without moving the page (moving it by code fights the Crown).
function rebuildLayer(why) {
  note(`rebuild screen layer (${why})`, false);
  ui.style.transform = 'translateZ(0)';
  ui.style.opacity = '0.99';
  setTimeout(() => requestAnimationFrame(() => {
    ui.style.transform = '';
    ui.style.opacity = '';
    note('layer back', false);
  }), 150);
}
onWake(() => rebuildLayer('woke'));

// ------------------------------------------------------------------ Crown and swipes
let lastMove = 0;
/** One step from the Crown or a swipe. dir +1: up / more / previous exercise. */
function step(dir) {
  if (view.screen === 'log') {
    const timed = isTimed(entries(training())[view.at].exerciseId);
    if (view.sel === 'kg' && !timed) {
      view.kg = dir > 0 ? kgUp(view.kg) : kgDown(view.kg); // 1, 1.25, 2, 2.5, 3, 3.75, … (js/steps.js)
    } else {
      const s = timed ? TIME_STEP : 1;
      view.reps = dir > 0 ? stepUp(view.reps, s) : stepDown(view.reps, s);
    }
    render();
  } else if (view.screen === 'training') {
    if (Date.now() - lastMove < 350) return; // one exercise per gesture
    const n = entries(training()).length;
    const next = view.at - dir;
    if (next < 0 || next > n) return;
    lastMove = Date.now();
    view.at = next;
    view.key = null;
    render();
  } else if (view.screen === 'plans') {
    const list = document.getElementById('list');
    if (list) { list.scrollTop -= dir * 40; view.listTop = list.scrollTop; }
  } else if (view.screen === 'wake') {
    const list = document.getElementById('list');
    if (list) list.scrollTop -= dir * 40;
  }
}

// The Crown scrolls a tall empty page behind the fixed screen; every 18 px is
// one step, and the page is put back in the middle when the Crown rests.
const MID = 3000;
let last = MID, settling = false, rest = null;
function toMiddle() { settling = true; scrollTo(0, MID); last = MID; setTimeout(() => { settling = false; }, 80); }
addEventListener('scroll', () => {
  if (settling) { last = scrollY; return; }
  let d = scrollY - last;
  while (Math.abs(d) >= 18) {
    step(d > 0 ? -1 : 1); // Crown up (page up) = more
    last += d > 0 ? 18 : -18;
    d = scrollY - last;
  }
  clearTimeout(rest);
  rest = setTimeout(toMiddle, 400);
}, { passive: true });
addEventListener('wheel', e => { if (Math.abs(e.deltaY) >= 1) { e.preventDefault(); step(e.deltaY > 0 ? -1 : 1); } }, { passive: false });
addEventListener('load', () => {
  for (const ms of [50, 600]) setTimeout(() => { toMiddle(); rebuildLayer('opened'); }, ms);
});
toMiddle();

// Swipes: on a number, 1 step per 18 px; on an exercise, one swipe = next or previous.
let y0 = null;
ui.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; swiped = false; }, { passive: true });
ui.addEventListener('touchmove', e => {
  if (y0 === null || view.screen === 'plans' || view.screen === 'wake') return;
  e.preventDefault();
  const dy = y0 - e.touches[0].clientY;
  if (view.screen === 'log') {
    const field = e.target.closest('[data-field]');
    if (!field) return;
    if (view.sel !== field.dataset.field) { view.sel = field.dataset.field; render(); }
    let d = dy;
    while (Math.abs(d) >= 18) { step(d > 0 ? 1 : -1); y0 -= d > 0 ? 18 : -18; d = y0 - e.touches[0].clientY; swiped = true; }
  } else if (view.screen === 'training' && Math.abs(dy) >= 30) {
    step(dy > 0 ? -1 : 1); // swipe up = next exercise
    y0 = null;
    swiped = true;
  }
}, { passive: false });
ui.addEventListener('touchend', () => { y0 = null; setTimeout(() => { swiped = false; }, 50); }, { passive: true });

// A quick second tap is a tap, not a zoom (but a quick flick of the list is no tap).
let lastTouch = 0, tx = 0, ty = 0;
document.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
document.addEventListener('touchend', e => {
  const c = e.changedTouches[0];
  const tap = Math.hypot(c.clientX - tx, c.clientY - ty) < 10;
  if (Date.now() - lastTouch < 350 && tap) { e.preventDefault(); if (!swiped) e.target.click?.(); }
  lastTouch = tap ? Date.now() : 0;
}, { passive: false });
// Holding a finger still on the screen for a second opens the wake log.
let hold = null, hx = 0, hy = 0;
document.addEventListener('touchstart', e => {
  clearTimeout(hold);
  hx = e.touches[0].clientX; hy = e.touches[0].clientY;
  hold = setTimeout(() => { swiped = true; openWake(); render(); }, 1000);
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (Math.hypot(e.touches[0].clientX - hx, e.touches[0].clientY - hy) > 10) clearTimeout(hold);
}, { passive: true });
document.addEventListener('touchend', () => clearTimeout(hold), { passive: true });
document.addEventListener('touchcancel', () => clearTimeout(hold), { passive: true });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });

// ------------------------------------------------------------------ connecting
async function callFunction(body) {
  const res = await fetch(FUNCTION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

let pairTimer = null;
async function pairStart() {
  clearTimeout(pairTimer);
  view.screen = 'pair';
  view.pair = null;
  view.message = 'Asking for a code…';
  render();
  try {
    const start = await callFunction({ action: 'start', name: 'Apple Watch' });
    view.pair = { id: start.id, code: String(start.code), status: 'waiting' };
    view.message = '';
    render();
    pairTimer = setTimeout(pairPoll, 3000);
  } catch (error) {
    view.pair = null;
    view.screen = 'error';
    view.message = `Could not get a code (${error.message}).`;
    render();
  }
}

async function pairPoll() {
  const p = view.pair;
  if (!p || view.screen !== 'pair') return;
  try {
    const answer = await callFunction({ action: 'poll', id: p.id });
    if (answer.status === 'allowed') {
      view.message = 'Connected. Loading…';
      render();
      await db.auth.setSession({ access_token: answer.access_token, refresh_token: answer.refresh_token });
      return; // onAuthStateChange takes it from here
    }
    if (answer.status === 'denied' || answer.status === 'expired') {
      p.status = answer.status;
      render();
      return;
    }
    view.message = '';
  } catch (error) {
    view.message = 'No connection, still trying…';
  }
  render();
  pairTimer = setTimeout(pairPoll, 3000);
}

// ------------------------------------------------------------------ loading and news
let started = false;
let pollTimer = null;

async function load(user) {
  resetState();
  state.user = user;
  view.screen = 'loading';
  view.message = '';
  render();
  const fromWatch = await openLocal().catch(() => false);
  // The quick checks start now, not after the full reload below: over the
  // watch's connection that can take long, and the copy from last time may be
  // out of date (e.g. the training was finished on the phone meanwhile).
  if (hasWebSocket) listen(user.id); // (the Apple Watch has none: the checks do it)
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { if (!document.hidden) poll().catch(() => {}); }, POLL_MS);
  if (fromWatch) {
    view.screen = training() ? 'training' : 'plans';
    render();
    poll().catch(() => {});
  }
  try {
    await refreshFromServer();
  } catch (error) {
    log('watch', `load: ${error.message}`);
    if (!fromWatch) {
      view.screen = 'error';
      view.message = 'Could not load your plans. Check the connection.';
      render();
      return;
    }
  }
  if (view.screen === 'loading') view.screen = training() ? 'training' : 'plans';
  render();
}

/**
 * Asks what changed, in case Realtime does not reach the watch: a training
 * started elsewhere (checkRunning), and the revision of the one on screen,
 * which also tells when it was finished or discarded on the phone.
 */
async function poll() {
  checkRunning();
  const t = training();
  if (!t || t.id === null) return;
  const { data } = await db.from('trainings').select('client_id, revision, ended_at, archived').eq('client_id', t.clientId).maybeSingle();
  if (data) revised(data.client_id, data.revision ?? 0, data);
}

async function onSession(session) {
  const user = session?.user ?? null;
  if (user && started && state.user?.id === user.id) return;
  if (!user) {
    stop();
    clearInterval(pollTimer);
    if (state.loaded && state.user) {
      // The login ended (revoked or expired): changes stay on the watch until the next connection.
      setPaused(true);
      log('watch', 'session lost');
    }
    started = false;
    if (view.screen !== 'pair') { view.pair = null; view.screen = 'pair'; render(); }
    return;
  }
  started = true;
  setPaused(false);
  remember({ connectedAt: memo.connectedAt ?? Date.now() });
  await load(user);
}

// Changes made elsewhere (the phone): reload, and show what is current.
onRemote(kind => {
  if (!state.user) return;
  if (kind === 'new' || kind === 'loaded') refreshFromServer().then(render, () => {});
  else render();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.user) return;
  poll().catch(() => {});
  render();
});

function boot() {
  view.screen = 'loading';
  view.message = '';
  render();
  const slow = setTimeout(() => {
    if (view.screen === 'loading' && !state.user) { view.message = 'The login check does not answer.'; render(); }
  }, 10_000);
  db.auth.getSession().then(({ data }) => {
    clearTimeout(slow);
    if (!data.session) { view.screen = 'pair'; render(); }
  }, error => {
    clearTimeout(slow);
    log('watch', `login check: ${error.message}`);
    view.screen = 'pair';
    render();
  });
}

// Supabase advises not to call it from inside this callback, hence setTimeout.
db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));
boot();

