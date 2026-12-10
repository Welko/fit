// Print world positions of the joints for a pose: node joints.cjs ex/name
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage(); p.on('console', m => console.log(m.text())); p.on('pageerror', e => console.log('error', e.message));
  await p.goto(`http://localhost:8765/render.html?pose=${process.argv[2]}&frame=0&w=64&h=64&style=shade`);
  await p.waitForFunction(() => window.renderDone);
  await p.evaluate(() => {
    const fig = window.lastFigure; const f = v => v.toArray().map(x => x.toFixed(3)).join(', ');
    for (const sd of ['L', 'R']) {
      const L = fig.limbs[sd], P = m => [m.elements[12], m.elements[13], m.elements[14]].map(x => x.toFixed(3)).join(', ');
      console.log(sd, 'shoulder', P(L.ua.matrix), 'elbow', P(L.fa.matrix), 'hand', f(fig.hand(sd).p), 'hip', P(L.th.matrix), 'knee', P(L.sh.matrix), 'ankle', P(L.ft.matrix));
    }
  });
  await b.close();
})();
