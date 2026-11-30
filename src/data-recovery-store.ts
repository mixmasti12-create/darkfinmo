const DATABASE_NAME = "darkfinmo-data-recovery-dot-ledger";
const DATABASE_VERSION = 1;
const STORE_NAME = "observations";
const MAX_RECORDS = 5_000;

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable in this browser. The live collector will not keep an in-memory-only archive."));
  }
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "dotId" });
        store.createIndex("receivedAt", "receivedAt", { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error ?? new Error("The local observation database could not be opened."));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error("The local observation database is blocked by another open tab. Close older DarkFinMo tabs and retry."));
    };
  });
  return databasePromise;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("The local observation transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("The local observation transaction was aborted."));
  });
}

export async function listDataRecoveryDots(limit = MAX_RECORDS): Promise<any[]> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const request = transaction.objectStore(STORE_NAME).getAll();
  const rows = await new Promise<any[]>((resolve, reject) => {
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error ?? new Error("Local observations could not be read."));
  });
  await transactionDone(transaction);
  return rows
    .sort((left, right) => String(right.receivedAt).localeCompare(String(left.receivedAt)))
    .slice(0, Math.max(1, Math.min(MAX_RECORDS, limit)));
}

export async function saveDataRecoveryDots(records: any[]): Promise<void> {
  const incoming = Array.isArray(records)
    ? records.filter((record) => record && typeof record.dotId === "string")
    : [];
  if (!incoming.length) return;
  const database = await openDatabase();
  const write = database.transaction(STORE_NAME, "readwrite");
  const store = write.objectStore(STORE_NAME);
  for (const record of incoming) store.put(record);
  await transactionDone(write);

  const read = database.transaction(STORE_NAME, "readonly");
  const allRequest = read.objectStore(STORE_NAME).getAll();
  const all = await new Promise<any[]>((resolve, reject) => {
    allRequest.onsuccess = () => resolve(Array.isArray(allRequest.result) ? allRequest.result : []);
    allRequest.onerror = () => reject(allRequest.error ?? new Error("The local retention check failed."));
  });
  await transactionDone(read);
  if (all.length <= MAX_RECORDS) return;

  const oldest = all
    .sort((left, right) => String(left.receivedAt).localeCompare(String(right.receivedAt)))
    .slice(0, all.length - MAX_RECORDS);
  const prune = database.transaction(STORE_NAME, "readwrite");
  const pruneStore = prune.objectStore(STORE_NAME);
  for (const record of oldest) pruneStore.delete(record.dotId);
  await transactionDone(prune);
}

export async function getDataRecoveryDotCount(): Promise<number> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const request = transaction.objectStore(STORE_NAME).count();
  const count = await new Promise<number>((resolve, reject) => {
    request.onsuccess = () => resolve(Number(request.result) || 0);
    request.onerror = () => reject(request.error ?? new Error("The local observation count could not be read."));
  });
  await transactionDone(transaction);
  return count;
}
