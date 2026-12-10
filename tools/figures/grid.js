// Render one frame of several poses and tile them into a labelled grid (needs ImageMagick `montage`).
// node grid.js out.png [pose[:frame] ...]   (default: every file in poses/, frame 0)
const { chromium } = require('playwright');
const capture = require('./capture');
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const [out = 'grid.png', ...args] = process.argv.slice(2);
const list = args.length ? args : fs.readdirSync(path.join(__dirname, 'poses/ex')).filter(f => f.endsWith('.json')).filter(f => !f.startsWith('_')).map(f => 'ex/' + f.slice(0, -5)).sort();
const SS = +(process.env.SS || 1); // supersampling: render SS× larger, scale down
const extra0 = process.env.EXTRA || '&w=560&h=560&style=shade&dpr=1.5', dpr = +((extra0.match(/&dpr=([\d.]+)/) || [])[1] || 1);
const extra = extra0.replace(/&dpr=[\d.]+/, '') + `&dpr=${dpr * SS}`;
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grid-')), files = [];
  for (const item of list) {
    const [pose, frame = '0'] = item.split(':');
    const name = JSON.parse(fs.readFileSync(path.join(__dirname, 'poses', pose + '.json'))).name;
    const p = await b.newPage();
    p.on('pageerror', e => console.log(pose, 'error:', e.message));
    await p.goto(`http://localhost:8765/render.html?pose=${pose}&frame=${frame}${extra}`);
    await p.waitForFunction(() => window.renderDone, null, { timeout: 60000 });
    const f = path.join(tmp, `${files.length}.png`);
    await capture(p, f, SS); await p.close();
    files.push('-label', name, f);
  }
  await b.close();
  execFileSync('montage', [...files, '-tile', process.env.TILE || '2x', '-geometry', '+12+12', '-pointsize', process.env.PT || '30', '-background', 'white', out]);
  console.log('wrote', out);
})();
