export interface RecoveredResearchPage {
  sourceUrl: string;
  finalUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  publishedAt: string | null;
  publisherDeclaredAuthors?: string[];
  publisherDeclaredName?: string | null;
  publisherAttributionStatus?: "self_declared_unverified" | "not_reported";
  headings: string[];
  text: string;
  wordCount: number;
  paragraphCount: number;
  paragraphs: string[];
  retrievedAt: string;
  contentType: string;
  status: "extracted_unverified_public_page";
  savedAt?: string;
}

const DATABASE_NAME = "darkfinmo-recovered-research";
const DATABASE_VERSION = 1;
const STORE_NAME = "pages";
const MAX_SAVED_PAGES = 25;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser does not support local research storage."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "sourceUrl" });
        store.createIndex("savedAt", "savedAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local research storage could not be opened."));
    request.onblocked = () => reject(new Error("Local research storage is blocked by another open DarkFinMo tab."));
  });
}

export async function saveRecoveredResearchPage(
  page: RecoveredResearchPage,
): Promise<RecoveredResearchPage> {
  if (!page || !/^https:\/\//i.test(page.sourceUrl) || !page.text?.trim()) {
    throw new Error("A recovered public HTTPS page with readable text is required.");
  }
  const publisherDeclaredAuthors: string[] = [];
  const seenPublisherAuthors = new Set<string>();
  for (const rawAuthor of (page.publisherDeclaredAuthors ?? []).slice(0, 20)) {
    const author = rawAuthor.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    const key = author.toLowerCase();
    if (author && !seenPublisherAuthors.has(key) && publisherDeclaredAuthors.length < 5) {
      seenPublisherAuthors.add(key);
      publisherDeclaredAuthors.push(author);
    }
  }
  const publisherDeclaredName = page.publisherDeclaredName
    ? page.publisherDeclaredName.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180) || null
    : null;
  const publisherAttributionStatus = publisherDeclaredAuthors.length || publisherDeclaredName
    ? "self_declared_unverified" as const : "not_reported" as const;
  const saved: RecoveredResearchPage = {
    ...page,
    text: page.text.slice(0, 18_000),
    paragraphs: (page.paragraphs ?? []).slice(0, 8).map((item) => item.slice(0, 900)),
    headings: (page.headings ?? []).slice(0, 20).map((item) => item.slice(0, 180)),
    publisherDeclaredAuthors,
    publisherDeclaredName,
    publisherAttributionStatus,
    savedAt: new Date().toISOString(),
  };
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      store.put(saved);
      const request = store.getAll();
      request.onsuccess = () => {
        const rows = (request.result as RecoveredResearchPage[])
          .sort((a, b) => Date.parse(b.savedAt ?? "") - Date.parse(a.savedAt ?? ""));
        for (const old of rows.slice(MAX_SAVED_PAGES)) store.delete(old.sourceUrl);
      };
      request.onerror = () => reject(request.error ?? new Error("Saved page list could not be updated."));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("The page could not be saved to this browser."));
      transaction.onabort = () => reject(transaction.error ?? new Error("The local save was cancelled."));
    });
    return saved;
  } finally {
    database.close();
  }
}

export async function listRecoveredResearchPages(limit = MAX_SAVED_PAGES): Promise<RecoveredResearchPage[]> {
  const database = await openDatabase();
  try {
    const rows = await new Promise<RecoveredResearchPage[]>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve((request.result as RecoveredResearchPage[])
        .sort((a, b) => Date.parse(b.savedAt ?? "") - Date.parse(a.savedAt ?? ""))
        .slice(0, Math.max(1, Math.min(MAX_SAVED_PAGES, Math.floor(limit)))));
      request.onerror = () => reject(request.error ?? new Error("Saved local pages could not be read."));
    });
    return rows;
  } finally {
    database.close();
  }
}

export async function removeRecoveredResearchPage(sourceUrl: string): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(sourceUrl);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("The saved page could not be removed."));
    });
  } finally {
    database.close();
  }
}
