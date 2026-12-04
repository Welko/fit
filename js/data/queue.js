// Saves run one at a time per object (a set, an item, …), so an insert
// always finishes before the update or delete that follows it.
import { toastError } from '../ui/toast.js';

const chains = new WeakMap();
const pending = new Map();
const running = new Set();

export function enqueue(target, save) {
  const next = (chains.get(target) ?? Promise.resolve()).then(save).catch(toastError);
  chains.set(target, next);
  running.add(next);
  next.finally(() => running.delete(next));
  return next;
}

/** Debounced enqueue: only the last call within `delay` ms runs. */
export function saveLater(target, save, delay = 600) {
  cancel(target);
  pending.set(target, { save, timer: setTimeout(() => runPending(target), delay) });
}

export function cancel(target) {
  clearTimeout(pending.get(target)?.timer);
  pending.delete(target);
}

function runPending(target) {
  const { save } = pending.get(target);
  cancel(target);
  enqueue(target, save);
}

export async function flushSaves() {
  [...pending.keys()].forEach(runPending);
  await Promise.all(running);
}
