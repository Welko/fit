// Writes watch/garmin/source/TestsSteps.mc from steps.json, so the Garmin app's
// unit tests check the same examples as the phone. The watch keeps whole numbers
// (grams), so every value is multiplied by 1000.
//   node tests/rules/garmin.js          write the file
//   node tests/rules/garmin.js --check  fail if the file is out of date (run.js does this)
import { readFileSync, writeFileSync } from 'node:fs';

const json = new URL('./steps.json', import.meta.url);
const out = new URL('../../watch/garmin/source/TestsSteps.mc', import.meta.url);

export function garminTests() {
  const { cases } = JSON.parse(readFileSync(json));
  const k = v => (v === null ? 'null' : String(Math.round(v * 1000)));
  // (The dial is the phone's only; the watch has + and − and the Crown.)
  const call = c => (c.op === 'kgUp' || c.op === 'kgDown' ? `Steps.${c.op}(${k(c.value)})` : `Steps.${c.op}(${k(c.value)}, ${k(c.step)})`);
  const lines = cases
    .filter(c => ['up', 'down', 'kgUp', 'kgDown'].includes(c.op))
    .map(c => (c.want === null
      ? `    Test.assert(${call(c)} == null);`
      : `    Test.assertEqual(${call(c)}, ${k(c.want)});`));
  return `import Toybox.Lang;
import Toybox.Test;

// Written by tests/rules/garmin.js from tests/rules/steps.json; do not edit.
// Values are x1000 (the watch counts grams).

(:test)
function testSharedSteps(logger as Test.Logger) as Boolean {
${lines.join('\n')}
    return true;
}
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = garminTests();
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(out, 'utf8'); } catch { /* missing */ }
    if (now !== text) { console.log('✗ TestsSteps.mc is out of date: node tests/rules/garmin.js'); process.exit(1); }
    console.log('Garmin examples up to date');
  } else {
    writeFileSync(out, text);
    console.log('wrote watch/garmin/source/TestsSteps.mc');
  }
}
