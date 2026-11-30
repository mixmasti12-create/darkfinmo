const DATABASE_NAME = "darkfinmo-data-recovery-dot-ledger";
const DATABASE_VERSION = 3;
const STORE_NAME = "observations";
const MAX_RECORDS = 5_000;
const HISTORY_STORE_NAME = "historicalCandles";
const MAX_HISTORY_RECORDS = 20_000;
const HISTORY_TRADE_STORE_NAME = "historicalTrades";
const TRADE_CURSOR_STORE_NAME = "historicalTradeCursors";
const MAX_HISTORY_TRADE_RECORDS = 100_000;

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
      if (!database.objectStoreNames.contains(HISTORY_STORE_NAME)) {
        const history = database.createObjectStore(HISTORY_STORE_NAME, { keyPath: "identityKey" });
        history.createIndex("sourceTimestamp", "sourceTimestamp", { unique: false });
        history.createIndex("symbolInterval", ["symbol", "intervalMinutes"], { unique: false });
      }
      if (!database.objectStoreNames.contains(HISTORY_TRADE_STORE_NAME)) {
        const trades = database.createObjectStore(HISTORY_TRADE_STORE_NAME, { keyPath: "identityKey" });
        trades.createIndex("sourceTimestamp", "sourceTimestamp", { unique: false });
        trades.createIndex("symbol", "symbol", { unique: false });
      }
      if (!database.objectStoreNames.contains(TRADE_CURSOR_STORE_NAME)) {
        database.createObjectStore(TRADE_CURSOR_STORE_NAME, { keyPath: "symbol" });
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

export async function listDataRecoveryHistoricalCandles(limit = MAX_HISTORY_RECORDS): Promise<any[]> {
  const database = await openDatabase();
  const transaction = database.transaction(HISTORY_STORE_NAME, "readonly");
  const request = transaction.objectStore(HISTORY_STORE_NAME).getAll();
  const rows = await new Promise<any[]>((resolve, reject) => {
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error ?? new Error("Historical candles could not be read."));
  });
  await transactionDone(transaction);
  return rows
    .sort((left, right) =>
      String(left.symbol).localeCompare(String(right.symbol)) ||
      Number(left.intervalMinutes) - Number(right.intervalMinutes) ||
      String(left.sourceTimestamp).localeCompare(String(right.sourceTimestamp))
    )
    .slice(-Math.max(1, Math.min(MAX_HISTORY_RECORDS, limit)));
}

export async function saveDataRecoveryHistoricalCandles(records: any[]): Promise<{ saved: number; revised: number }> {
  const incoming = Array.isArray(records)
    ? records.filter((record) =>
      record &&
      typeof record.identityKey === "string" &&
      typeof record.dotId === "string" &&
      record.isCommitted === true
    )
    : [];
  if (!incoming.length) return { saved: 0, revised: 0 };
  const database = await openDatabase();

  // Read existing identities in a separate completed transaction before writing.
  // This avoids awaiting IndexedDB requests while a readwrite transaction is open.
  const readExisting = database.transaction(HISTORY_STORE_NAME, "readonly");
  const existingRequest = readExisting.objectStore(HISTORY_STORE_NAME).getAll();
  const existing = await new Promise<any[]>((resolve, reject) => {
    existingRequest.onsuccess = () => resolve(Array.isArray(existingRequest.result) ? existingRequest.result : []);
    existingRequest.onerror = () => reject(existingRequest.error ?? new Error("Existing historical candles could not be checked."));
  });
  await transactionDone(readExisting);
  const byIdentity = new Map(existing.map((record) => [record.identityKey, record]));

  let revised = 0;
  const values = incoming.map((record) => {
    const prior = byIdentity.get(record.identityKey);
    if (prior && prior.contentHash !== record.contentHash) {
      revised += 1;
      return {
        ...record,
        revision: Number(prior.revision || 1) + 1,
        supersedesContentHash: prior.contentHash,
        previousRetrievedAt: prior.retrievedAt,
        quality: { ...record.quality, checks: [...record.quality.checks, "previous_candle_revision_replaced"] },
      };
    }
    return { ...record, revision: Number(prior?.revision || 1) };
  });

  const write = database.transaction(HISTORY_STORE_NAME, "readwrite");
  const store = write.objectStore(HISTORY_STORE_NAME);
  for (const record of values) store.put(record);
  await transactionDone(write);

  const read = database.transaction(HISTORY_STORE_NAME, "readonly");
  const allRequest = read.objectStore(HISTORY_STORE_NAME).getAll();
  const all = await new Promise<any[]>((resolve, reject) => {
    allRequest.onsuccess = () => resolve(Array.isArray(allRequest.result) ? allRequest.result : []);
    allRequest.onerror = () => reject(allRequest.error ?? new Error("Historical retention check failed."));
  });
  await transactionDone(read);
  if (all.length > MAX_HISTORY_RECORDS) {
    const oldest = all
      .sort((left, right) => String(left.retrievedAt).localeCompare(String(right.retrievedAt)))
      .slice(0, all.length - MAX_HISTORY_RECORDS);
    const prune = database.transaction(HISTORY_STORE_NAME, "readwrite");
    const pruneStore = prune.objectStore(HISTORY_STORE_NAME);
    for (const record of oldest) pruneStore.delete(record.identityKey);
    await transactionDone(prune);
  }
  return { saved: incoming.length, revised };
}

export async function getDataRecoveryHistoricalCandleCount(): Promise<number> {
  const database = await openDatabase();
  const transaction = database.transaction(HISTORY_STORE_NAME, "readonly");
  const request = transaction.objectStore(HISTORY_STORE_NAME).count();
  const count = await new Promise<number>((resolve, reject) => {
    request.onsuccess = () => resolve(Number(request.result) || 0);
    request.onerror = () => reject(request.error ?? new Error("Historical candle count could not be read."));
  });
  await transactionDone(transaction);
  return count;
}

export async function listDataRecoveryHistoricalTrades(limit = MAX_HISTORY_TRADE_RECORDS): Promise<any[]> {
  const database = await openDatabase();
  const transaction = database.transaction(HISTORY_TRADE_STORE_NAME, "readonly");
  const request = transaction.objectStore(HISTORY_TRADE_STORE_NAME).getAll();
  const rows = await new Promise<any[]>((resolve, reject) => {
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error ?? new Error("Historical trade rows could not be read."));
  });
  await transactionDone(transaction);
  return rows
    .sort((left, right) => {
      const symbolOrder = String(left.symbol).localeCompare(String(right.symbol));
      if (symbolOrder) return symbolOrder;
      const leftTime = BigInt(left.sourceTimestampNanoseconds);
      const rightTime = BigInt(right.sourceTimestampNanoseconds);
      if (leftTime < rightTime) return -1;
      if (leftTime > rightTime) return 1;
      const leftId = String(left.providerTradeId ?? "");
      const rightId = String(right.providerTradeId ?? "");
      if (/^\\d+$/.test(leftId) && /^\\d+$/.test(rightId)) {
        const leftNumericId = BigInt(leftId);
        const rightNumericId = BigInt(rightId);
        if (leftNumericId < rightNumericId) return -1;
        if (leftNumericId > rightNumericId) return 1;
      }
      return String(left.identityKey).localeCompare(String(right.identityKey));
    })
    .slice(-Math.max(1, Math.min(MAX_HISTORY_TRADE_RECORDS, limit)));
}

export async function getDataRecoveryHistoricalTradeCursor(symbol: string): Promise<any> {
  const database = await openDatabase();
  const transaction = database.transaction(TRADE_CURSOR_STORE_NAME, "readonly");
  const request = transaction.objectStore(TRADE_CURSOR_STORE_NAME).get(symbol);
  const cursor = await new Promise<any>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error ?? new Error("The saved historical trade cursor could not be read."));
  });
  await transactionDone(transaction);
  return cursor ?? {
    symbol,
    nextCursor: "0",
    pagesCompleted: 0,
    storedTrades: 0,
    lastUpdatedAt: null,
    caughtUpAt: null,
  };
}

export async function saveDataRecoveryHistoricalTradePage(
  symbol: string,
  records: any[],
  nextCursor: string,
  pageCursor: string,
): Promise<{ saved: number; totalStored: number; nextCursor: string }> {
  if (!/^\d{1,32}$/.test(symbol === "BTC/USD" || symbol === "ETH/USD" ? nextCursor : "")) {
    throw new Error("The next historical trade cursor must be a decimal nanosecond string for an enabled market.");
  }
  if (!/^\d{1,32}$/.test(pageCursor)) {
    throw new Error("The historical trade request cursor must be a decimal nanosecond string.");
  }
  const incoming = Array.isArray(records)
    ? records.filter((record) =>
      record &&
      record.symbol === symbol &&
      typeof record.identityKey === "string" &&
      typeof record.dotId === "string" &&
      record.eventType === "historical_trade"
    )
    : [];
  const database = await openDatabase();
  const read = database.transaction(HISTORY_TRADE_STORE_NAME, "readonly");
  const allRequest = read.objectStore(HISTORY_TRADE_STORE_NAME).getAll();
  const existing = await new Promise<any[]>((resolve, reject) => {
    allRequest.onsuccess = () => resolve(Array.isArray(allRequest.result) ? allRequest.result : []);
    allRequest.onerror = () => reject(allRequest.error ?? new Error("The historical trade retention check failed."));
  });
  await transactionDone(read);
  const known = new Set(existing.map((record) => record.identityKey));
  const incomingSeen = new Set<string>();
  const uniqueIncoming = incoming.filter((record) => {
    if (known.has(record.identityKey) || incomingSeen.has(record.identityKey)) return false;
    incomingSeen.add(record.identityKey);
    return true;
  });
  const totalStored = existing.length + uniqueIncoming.length;
  if (totalStored > MAX_HISTORY_TRADE_RECORDS) {
    throw new Error(
      "The browser-local historical trade limit of " + MAX_HISTORY_TRADE_RECORDS.toLocaleString("en-IN") +
      " records would be exceeded. Export a backup and stop recovery; no page or cursor was saved."
    );
  }

  const write = database.transaction([HISTORY_TRADE_STORE_NAME, TRADE_CURSOR_STORE_NAME], "readwrite");
  const tradesStore = write.objectStore(HISTORY_TRADE_STORE_NAME);
  for (const record of uniqueIncoming) tradesStore.put(record);
  const cursorStore = write.objectStore(TRADE_CURSOR_STORE_NAME);
  const oldCursorRequest = cursorStore.get(symbol);
  oldCursorRequest.onsuccess = () => {
    const prior = oldCursorRequest.result ?? { pagesCompleted: 0, storedTrades: 0 };
    const advanced = BigInt(nextCursor) > BigInt(pageCursor);
    cursorStore.put({
      symbol,
      nextCursor: advanced ? nextCursor : pageCursor,
      pagesCompleted: Number(prior.pagesCompleted || 0) + 1,
      storedTrades: Number(prior.storedTrades || 0) + uniqueIncoming.length,
      lastUpdatedAt: new Date().toISOString(),
      caughtUpAt: records.length === 0 ? new Date().toISOString() : null,
    });
  };
  await transactionDone(write);
  return { saved: uniqueIncoming.length, totalStored, nextCursor };
}

export async function getDataRecoveryHistoricalTradeCount(): Promise<number> {
  const database = await openDatabase();
  const transaction = database.transaction(HISTORY_TRADE_STORE_NAME, "readonly");
  const request = transaction.objectStore(HISTORY_TRADE_STORE_NAME).count();
  const count = await new Promise<number>((resolve, reject) => {
    request.onsuccess = () => resolve(Number(request.result) || 0);
    request.onerror = () => reject(request.error ?? new Error("Historical trade count could not be read."));
  });
  await transactionDone(transaction);
  return count;
}

export async function clearDataRecoveryHistoricalTradesForSymbol(symbol: string): Promise<number> {
  if (symbol !== "BTC/USD" && symbol !== "ETH/USD") {
    throw new Error("Only BTC/USD and ETH/USD historical trade archives can be cleared here.");
  }
  const database = await openDatabase();
  const transaction = database.transaction(HISTORY_TRADE_STORE_NAME, "readwrite");
  const store = transaction.objectStore(HISTORY_TRADE_STORE_NAME);
  const request = store.getAll();
  let deleted = 0;
  request.onsuccess = () => {
    for (const record of Array.isArray(request.result) ? request.result : []) {
      if (record?.symbol === symbol && typeof record.identityKey === "string") {
        store.delete(record.identityKey);
        deleted += 1;
      }
    }
  };
  await transactionDone(transaction);
  // The historicalTradeCursors object store is intentionally not touched:
  // after the user exports a backup and clears these rows, the next batch resumes.
  return deleted;
}
