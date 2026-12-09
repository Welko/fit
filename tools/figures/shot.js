const { chromium } = require('playwright');
const [pose = 'bench-press', out = 'out.png', extra = ''] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('console', m => console.log('console:', m.text())); p.on('pageerror', e => console.log('error:', e.message));
  await p.goto(`http://localhost:8765/render.html?pose=${pose}${extra}`);
  await p.waitForFunction(() => window.renderDone, null, { timeout: 60000 });
  await p.locator('canvas').screenshot({ path: out });
  await b.close();
})();
