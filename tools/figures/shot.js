const { chromium } = require('playwright');
const capture = require('./capture');
const [pose = 'ex/bench-barbell', out = 'out.png', extra0 = ''] = process.argv.slice(2);
// Output is w·dpr pixels per frame. SS=n renders n× larger and scales down (antialiasing).
const SS = +(process.env.SS || 1), dpr = +((extra0.match(/[?&]dpr=([\d.]+)/) || [])[1] || 1);
const extra = SS > 1 ? extra0.replace(/&dpr=[\d.]+/, '') + `&dpr=${dpr * SS}` : extra0;
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('console', m => console.log('console:', m.text())); p.on('pageerror', e => console.log('error:', e.message));
  await p.goto(`http://localhost:8765/render.html?pose=${pose}${extra}`);
  await p.waitForFunction(() => window.renderDone, null, { timeout: 60000 });
  await capture(p, out, SS);
  await b.close();
})();
