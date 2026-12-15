// Runs the real app (this repo's files) in a phone-sized Chromium, with
// fake-supabase.js in place of Supabase. Playwright must be installed (in
// Claude's cloud sessions it is); supabase-js comes from npm (npm install here).
const { chromium, devices } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { FakeSupabase, session, USER } = require('./fake-supabase');

const ROOT = path.resolve(__dirname, '../..');
const UMD = fs.readFileSync(require.resolve('@supabase/supabase-js/dist/umd/supabase.js'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const AUTH_KEY = 'sb-tpwvkixdxrsszkrtdnrw-auth-token';

const served = { root: ROOT }; // which copy of the app is served (a test may switch to another version)

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(served.root, p);
      if (!file.startsWith(served.root) || !fs.existsSync(file)) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(file));
    }).listen(0, () => resolve(server));
  });
}

/** Starts the app; `options` go to the fake (e.g. { trainings: 120 }). */
async function start(options = {}) {
  const server = await serve();
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: Number(process.env.DSF ?? 1), locale: 'en-GB', serviceWorkers: 'block' });
  const fake = new FakeSupabase(options);
  await context.route(/cdn\.jsdelivr\.net/, r => r.fulfill({ body: UMD, contentType: 'text/javascript' }));
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ body: '', contentType: 'text/css' }));
  await context.route(/supabase\.co/, route => fake.handle(route));
  await context.routeWebSocket(/supabase\.co/, () => {}); // Realtime: never connects
  await context.addInitScript(([key, value]) => {
    if (!localStorage.getItem(key) && !sessionStorage.getItem('no-session')) localStorage.setItem(key, value);
  }, [AUTH_KEY, JSON.stringify(session(USER))]);
  const page = await context.newPage();
  const h = { server, browser, context, page, fake, url: `http://localhost:${server.address().port}/`, errors: [], slowest: 0 };
  page.on('pageerror', e => h.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/WebSocket|Failed to load resource|ERR_/.test(m.text())) h.errors.push(m.text()); });

  /** Waits until fn() (run in the page) returns something truthy. */
  h.until = async (fn, { timeout = 20_000, label = 'condition', arg } = {}) => {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      last = await page.evaluate(fn, arg).catch(e => `error: ${e.message}`);
      if (last && !String(last).startsWith('error:')) return last;
      await page.waitForTimeout(150);
    }
    throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
  };
  /** Sync state: changes waiting on the phone. */
  h.status = () => page.evaluate(async () => {
    const outbox = await import('./js/data/outbox.js').catch(() => null); // (missing in older versions of the app)
    const sync = await import('./js/data/sync.js');
    const { state } = await import('./js/data/state.js');
    return {
      waiting: outbox?.waiting().length ?? 0,
      failed: outbox?.failed().length ?? 0,
      trainings: sync.pendingTrainings?.() ?? state.trainings.filter(sync.busy).length,
    };
  });
  h.synced = async (timeout = 30_000) => {
    const end = Date.now() + timeout;
    let s;
    while (Date.now() < end) {
      s = await h.status();
      if (!s.waiting && !s.trainings) return s;
      await page.waitForTimeout(200);
    }
    throw new Error(`Not synced: ${JSON.stringify(s)}`);
  };
  /** Network: 'online' also tells the page (as a phone does when the connection returns). */
  h.net = async (mode, { tell = true } = {}) => {
    fake.mode = mode;
    if (mode === 'online' && tell) await page.evaluate(() => dispatchEvent(new Event('online')));
  };
  /** A tap that must be answered quickly (the screen never waits for the network). */
  h.tap = async (selector, { within = 1500 } = {}) => {
    const t0 = Date.now();
    await page.click(selector, { timeout: within });
    const ms = Date.now() - t0;
    h.slowest = Math.max(h.slowest, ms);
  };
  h.type = async (selector, text) => {
    await page.fill(selector, text, { timeout: 1500 });
  };
  h.open = async (hash = '#/') => {
    await page.goto(h.url + hash);
    await h.until(() => document.querySelector('.nav'), { label: 'app on screen' });
  };
  /** Serves another copy of the app from now on (same address, so the same storage). */
  h.serveFrom = dir => { served.root = path.resolve(dir); };
  h.close = async () => {
    served.root = ROOT;
    await browser.close();
    server.close();
  };
  return h;
}

module.exports = { start, AUTH_KEY, USER };
