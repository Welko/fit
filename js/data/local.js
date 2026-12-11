// Storage on the phone (IndexedDB): survives reloads, closing the app and
// restarting the phone. Holds trainings not yet confirmed by the server, the
// training in progress, and a copy of the last data loaded, for offline starts.

const DB_NAME = 'reps';
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('trainings'); // clientId → { training, version, synced }
      req.result.createObjectStore('cache'); // name → value
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run(store, mode, action) {
  const idb = await open();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const putTraining = record => run('trainings', 'readwrite', s => s.put(record, record.training.clientId));
export const deleteTraining = clientId => run('trainings', 'readwrite', s => s.delete(clientId));
export const allTrainings = () => run('trainings', 'readonly', s => s.getAll());
export const putCache = (name, value) => run('cache', 'readwrite', s => s.put(value, name));
export const getCache = name => run('cache', 'readonly', s => s.get(name));
export const clearLocal = () => Promise.all([run('trainings', 'readwrite', s => s.clear()), run('cache', 'readwrite', s => s.clear())]);

// Ask the browser not to clear this storage under pressure (no-op where unsupported).
navigator.storage?.persist?.().catch(() => {});
