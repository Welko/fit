// Stepping a number up or down (reps, seconds, kg): one set of rules for every
// Reps screen. The phone (js/ui/dial.js, js/views/training.js) and the watch
// page use this file directly; the Garmin app must match the examples in
// tests/rules/steps.json, which `node tests/rules/run.js` checks against
// this file.
//
// Rules:
// - Empty (null) counts as 0.
// - Up: the next multiple of the step above the value (8 → 9; 61 with step
//   1.25 → 61.25); down: the next multiple below (61 → 60).
// - Reaching 0 or less clears the value (null): 0 reps or 0 kg means "not set".
// - Results are rounded to the step's decimals, so 0.1 + 0.2 stays 0.3.

const decimalsOf = step => (String(step).split('.')[1] ?? '').length;
const round = (v, step) => Number(v.toFixed(decimalsOf(step)));

/** 0 or less is no value. */
export const zeroClears = v => (v === null || v === undefined || v <= 0 ? null : v);

/** One step up from `value` (null = 0): the next multiple of `step`. */
export function stepUp(value, step) {
  const v = value ?? 0;
  return round((Math.floor(round(v / step, 0.000001)) + 1) * step, step);
}

/** One step down from `value`: the next multiple of `step` below; 0 clears (null). */
export function stepDown(value, step) {
  const v = value ?? 0;
  return zeroClears(round((Math.ceil(round(v / step, 0.000001)) - 1) * step, step));
}
