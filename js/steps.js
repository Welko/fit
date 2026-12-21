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

// Kilograms. + and − (and the watch's Crown) go through every weight that is a
// whole kilo or a multiple of 1.25 kg: 1, 1.25, 2, 2.5, 3, 3.75, 4, 5, 6, 6.25,
// 7, 7.5, 8, 8.75, 9, 10, 11, 11.25, … So dumbbells (1 kg), small plates
// (1.25) and plate pairs (2.5) are all reachable without choosing a step.
const isKgStop = kg => Number.isInteger(Math.round(kg * 100) / 100) || Math.abs(kg / 1.25 - Math.round(kg / 1.25)) < 1e-9;

/** The next weight up from `kg` (null = 0). */
export function kgUp(kg) {
  let v = Math.floor((kg ?? 0) * 4 + 1e-9) / 4 + 0.25; // stops are all on quarter kilos
  while (!isKgStop(v)) v += 0.25;
  return Math.round(v * 100) / 100;
}

/** The next weight down from `kg`; reaching 0 clears it (null). */
export function kgDown(kg) {
  let v = Math.ceil((kg ?? 0) * 4 - 1e-9) / 4 - 0.25;
  while (v > 0 && !isKgStop(v)) v -= 0.25;
  return zeroClears(Math.round(v * 100) / 100);
}

/**
 * The phone's number dial, from a start weight: ±1 and ±1.25 kg first, then
 * jumps to the multiples of 2.5 kg. A first drag gets near ("zoomed out"), a
 * second one fine-tunes. Returns { up, down } for one step from a value.
 */
export function kgDial(start) {
  const round = v => Math.round(v * 100) / 100;
  const s = start ?? 0;
  return {
    up: v => (v < round(s + 1) ? round(s + 1) : v < round(s + 1.25) ? round(s + 1.25) : round((Math.floor(v / 2.5 + 1e-9) + 1) * 2.5)),
    down: v => Math.max(0, v > round(s - 1) ? round(s - 1) : v > round(s - 1.25) ? round(s - 1.25) : round((Math.ceil(v / 2.5 - 1e-9) - 1) * 2.5)),
  };
}
