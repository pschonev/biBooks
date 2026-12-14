import { type AutosaveRecord, isAutosaveRecord } from "./state/autosave";

const DATABASE_NAME = "bibooks";
const STORE_NAME = "autosave";
const RECORD_KEY = "current";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Storage is unavailable"));
    request.onblocked = () => reject(new Error("Storage is blocked"));
  });
}

function inStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = run(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
        request.onsuccess = () => {
          db.close();
          resolve(request.result);
        };
        request.onerror = () => {
          db.close();
          reject(request.error ?? new Error("Storage failed"));
        };
      }),
  );
}

export async function saveAutosave(record: AutosaveRecord): Promise<boolean> {
  try {
    await inStore("readwrite", (store) => store.put(record, RECORD_KEY));
    return true;
  } catch {
    return false;
  }
}

export async function loadAutosave(): Promise<AutosaveRecord | null> {
  try {
    const value: unknown = await inStore("readonly", (store) => store.get(RECORD_KEY));
    return isAutosaveRecord(value) ? value : null;
  } catch {
    return null;
  }
}

export async function clearAutosave(): Promise<void> {
  try {
    await inStore("readwrite", (store) => store.delete(RECORD_KEY));
  } catch {
    return;
  }
}
