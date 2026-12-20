// Checks js/steps.js against the shared examples: node tests/rules/run.js
import { readFileSync } from 'node:fs';
import { stepUp, stepDown, zeroClears } from '../../js/steps.js';

const { cases } = JSON.parse(readFileSync(new URL('./steps.json', import.meta.url)));
let failed = 0;
for (const c of cases) {
  const got = c.op === 'up' ? stepUp(c.value, c.step) : c.op === 'down' ? stepDown(c.value, c.step) : zeroClears(c.value);
  if (got !== c.want) {
    failed++;
    console.log(`✗ ${c.op}(${c.value}, ${c.step}) = ${got}, want ${c.want}`);
  }
}
console.log(failed ? `${failed} of ${cases.length} failed` : `all ${cases.length} passed`);
process.exit(failed ? 1 : 0);
