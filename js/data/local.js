// Storage on the phone (IndexedDB): survives reloads, closing the app and
// restarting the phone. Holds
//   trainings: trainings with changes the server may not have yet (sync.js)
//   outbox:    other changes waiting for the server, in order (outbox.js)
//   cache:     the last state shown (mirror.js), so the app opens without a connection
//
// iPhones sometimes close the database connection while the app is in the
// background; every call then opens it again and retries once.
import { log } from './diag.js';

const DB_NAME = 'reps';
const VERSION = 2;
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains('trainings')) idb.createObjectStore('trainings'); // clientId → record (sync.js)
      if (!idb.objectStoreNames.contains('cache')) idb.createObjectStore('cache'); // name → value
      if (!idb.objectStoreNames.contains('outbox')) idb.createObjectStore('outbox', { keyPath: 'seq' }); // seq → op
    };
    req.onsuccess = () => {
      const idb = req.result;
      idb.onclose = () => { opening = null; }; // closed by the browser: open again next time
      idb.onversionchange = () => { idb.close(); opening = null; }; // a newer version of the app wants to upgrade
      resolve(idb);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
    req.onblocked = () => log('idb', 'open blocked by another tab');
  });
  return opening;
}

function attempt(store, mode, action) {
  return open().then(idb => new Promise((resolve, reject) => {
    const tx = idb.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  }));
}

async function run(store, mode, action) {
  try {
    return await attempt(store, mode, action);
  } catch (error) {
    // "The database connection is closing", "Connection to Indexed Database server lost": open again, once.
    log('idb', `${store} ${mode}: ${error?.name} ${error?.message}`);
    opening = null;
    return attempt(store, mode, action);
  }
}

export const putTraining = record => run('trainings', 'readwrite', s => s.put(record, record.training.clientId));
export const deleteTraining = clientId => run('trainings', 'readwrite', s => s.delete(clientId));
export const allTrainings = () => run('trainings', 'readonly', s => s.getAll());

export const putOp = op => run('outbox', 'readwrite', s => s.put(op));
export const deleteOp = seq => run('outbox', 'readwrite', s => s.delete(seq));
export const allOps = () => run('outbox', 'readonly', s => s.getAll());

export const putCache = (name, value) => run('cache', 'readwrite', s => s.put(value, name));
export const getCache = name => run('cache', 'readonly', s => s.get(name));

// Ask the browser not to clear this storage under pressure (no-op where unsupported).
navigator.storage?.persist?.().catch(() => {});
