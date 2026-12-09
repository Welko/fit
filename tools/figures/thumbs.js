// Render a 256×256 JPEG thumbnail per exercise in catalog.json, plus a labelled contact sheet.
// node thumbs.js [outDir] [id ...]     (needs the http server on :8765 and ImageMagick)
// Rendered at 256·SS px and scaled down (antialiasing); JPEG quality 80 like the app's own uploads (js/data/images.js).
const { chromium } = require('playwright');
const capture = require('./capture');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [outDir = 'thumbs', ...ids] = process.argv.slice(2);
const SS = +(process.env.SS || 4); // supersampling: rendered at 256·SS px per side (SS² samples per pixel)
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'))).filter(e => !ids.length || ids.includes(String(e.id)));
fs.mkdirSync(outDir, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const sheet = [];
  for (const e of catalog) {
    if (!e.pose) continue;
    const p = await b.newPage();
    p.on('pageerror', err => console.log(e.id, e.name, 'error:', err.message));
    await p.goto(`http://localhost:8765/render.html?pose=${e.pose}&frame=0&w=256&h=256&dpr=${SS}&style=shade&lw=${e.lw || 0.5}`);
    await p.waitForFunction(() => window.renderDone, null, { timeout: 60000 });
    const png = path.join(outDir, `${e.id}.png`), jpg = path.join(outDir, `${e.id}.jpg`);
    await capture(p, png); await p.close();
    execFileSync('convert', [png, '-resize', '256x256', '-strip', '-quality', '80', jpg]);
    fs.unlinkSync(png);
    sheet.push('-label', `${e.id} ${e.name}`, jpg);
  }
  await b.close();
  if (sheet.length) execFileSync('montage', [...sheet, '-tile', '4x', '-geometry', '256x256+6+6', '-pointsize', '15', '-background', 'white', path.join(outDir, 'sheet.png')]);
  const bytes = catalog.filter(e => e.pose).reduce((n, e) => n + fs.statSync(path.join(outDir, `${e.id}.jpg`)).size, 0);
  console.log(`${sheet.length / 3} thumbnails, ${(bytes / 1024).toFixed(0)} KB`);
})();
