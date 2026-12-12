import test from "node:test";
import assert from "node:assert/strict";
import { analyzeEntityDocument, ENTITY_DOCUMENT_LIMITS } from "../src/entity-core-documents.ts";

const encoder = new TextEncoder();
function makeRuntime(pages, options = {}) {
  const calls = [];
  let destroyed = false;
  let cleanedPages = 0;
  let cleanedDocument = 0;
  let passwordHandler;
  const document = {
    numPages: pages.length,
    async getPage(pageNumber) {
      const rows = pages[pageNumber - 1] ?? [];
      return {
        async getTextContent() { return { items: rows }; },
        cleanup() { cleanedPages += 1; },
      };
    },
    async cleanup() { cleanedDocument += 1; },
  };
  const task = {
    promise: Promise.resolve(document),
    get onPassword() { return passwordHandler; },
    set onPassword(value) { passwordHandler = value; },
    async destroy() { destroyed = true; },
  };
  const runtime = {
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument(input) {
      calls.push(input);
      if (options.passwordOnLoad) {
        task.promise = new Promise((resolve, reject) => {
          queueMicrotask(() => {
            passwordHandler?.(() => {}, 1);
            reject(new Error("password required"));
          });
        });
      } else if (options.neverResolves) {
        task.promise = new Promise(() => {});
      }
      return task;
    },
  };
  return {
    runtime,
    calls,
    state: () => ({ destroyed, cleanedPages, cleanedDocument }),
  };
}

async function analyzePdf(pages, options = {}) {
  const bytes = encoder.encode("%PDF-1.7 local test bytes");
  const fake = makeRuntime(pages, options);
  const result = await analyzeEntityDocument(
    { name: options.name ?? "local-report.pdf", size: bytes.length, bytes },
    { pdfjsLoader: async () => fake.runtime, pdfLimits: options.pdfLimits },
  );
  return { result, fake };
}

test("Entity Core extracts selectable PDF text locally and preserves page numbers", async () => {
  const { result, fake } = await analyzePdf([
    [{ str: "Quarterly financial report" }, { str: "Revenue increased", hasEOL: true }, { str: "by 8 percent." }],
    [{ str: "Operating costs remained stable.", hasEOL: true }],
  ]);
  assert.equal(result.kind, "pdf");
  assert.equal(result.pdfProfile?.pageCount, 2);
  assert.equal(result.pdfProfile?.extractedPageCount, 2);
  assert.equal(result.pdfProfile?.pagesWithoutSelectableText, 0);
  assert.match(result.preview, /Page 1/);
  assert.match(result.preview, /Quarterly financial report/);
  assert.match(result.preview, /Page 2/);
  assert.match(result.preview, /Operating costs remained stable/);
  assert.deepEqual(fake.state(), { destroyed: true, cleanedPages: 2, cleanedDocument: 1 });
  assert.equal(fake.calls.length, 1);
  assert.ok(fake.calls[0].data instanceof Uint8Array);
  assert.equal("url" in fake.calls[0], false);
  assert.equal(fake.calls[0].isEvalSupported, false);
  assert.equal(fake.calls[0].enableXfa, false);
  assert.equal(fake.calls[0].useWasm, false);
  assert.equal(fake.calls[0].disableAutoFetch, true);
  assert.equal(fake.calls[0].disableStream, true);
});

test("Entity Core refuses scanned PDFs that contain no selectable text instead of claiming OCR", async () => {
  const fake = makeRuntime([[], [{ str: "  " }]]);
  const bytes = encoder.encode("%PDF-1.7");
  await assert.rejects(
    () => analyzeEntityDocument(
      { name: "scanned.pdf", size: bytes.length, bytes },
      { pdfjsLoader: async () => fake.runtime },
    ),
    /no selectable text.*scanned or image-only.*OCR is not supported/i,
  );
  assert.equal(fake.state().destroyed, true);
});

test("Entity Core caps PDF page count before extracting pages", async () => {
  const fake = makeRuntime([[{ str: "Page one" }], [{ str: "Page two" }]]);
  const bytes = encoder.encode("%PDF");
  await assert.rejects(
    () => analyzeEntityDocument(
      { name: "long.pdf", size: bytes.length, bytes },
      {
        pdfjsLoader: async () => fake.runtime,
        pdfLimits: { maxPages: 1, maxPageTextItems: 5_000, maxPageChars: 3_000, maxTotalChars: 7_200, timeoutMs: 1_000 },
      },
    ),
    /supports up to 1 page/i,
  );
  assert.equal(fake.state().destroyed, true);
  assert.equal(fake.state().cleanedPages, 0);
});

test("Entity Core caps PDF text items per page and retains explicit truncation warnings", async () => {
  const { result } = await analyzePdf([
    [{ str: "first bounded item" }, { str: "second bounded item" }, { str: "this third item must be omitted" }],
  ], {
    pdfLimits: {
      maxPages: 40,
      maxPageTextItems: 2,
      maxPageChars: 100,
      maxTotalChars: 7_200,
      timeoutMs: 1_000,
    },
  });
  assert.match(result.preview, /first bounded item/);
  assert.match(result.preview, /second bounded item/);
  assert.doesNotMatch(result.preview, /third item/);
  assert.match(result.warnings.join(" "), /Page 1 text was capped by the per-page extraction limit/);
  assert.equal(result.pdfProfile?.truncatedPages, 1);
});

test("Entity Core caps total extracted PDF context and does not continue through later pages", async () => {
  const { result } = await analyzePdf([
    [{ str: "A".repeat(80) }],
    [{ str: "Later page that should not be extracted" }],
  ], {
    pdfLimits: {
      maxPages: 40,
      maxPageTextItems: 5_000,
      maxPageChars: 3_000,
      maxTotalChars: 50,
      timeoutMs: 1_000,
    },
  });
  assert.ok(result.pdfProfile?.extractedCharacters <= 50);
  assert.equal(result.pdfProfile?.extractedPageCount, 1);
  assert.equal(result.pdfProfile?.truncatedPages, 2);
  assert.doesNotMatch(result.preview, /Later page/);
  assert.match(result.warnings.join(" "), /total 50 character context limit/);
});

test("Entity Core rejects PDF intake above its compressed file-size ceiling", async () => {
  assert.equal(ENTITY_DOCUMENT_LIMITS.maxPdfFileBytes, 5 * 1024 * 1024);
  const bytes = new Uint8Array(ENTITY_DOCUMENT_LIMITS.maxPdfFileBytes + 1);
  assert.throws(
    () => analyzeEntityDocument({ name: "too-large.pdf", size: bytes.length, bytes }),
    /PDF no larger than 5 MiB/,
  );
});

test("Entity Core stops a PDF worker when extraction exceeds the processing deadline", async () => {
  const fake = makeRuntime([], { neverResolves: true });
  const bytes = encoder.encode("%PDF");
  await assert.rejects(
    () => analyzeEntityDocument(
      { name: "slow.pdf", size: bytes.length, bytes },
      {
        pdfjsLoader: async () => fake.runtime,
        pdfLimits: { maxPages: 40, maxPageTextItems: 100, maxPageChars: 100, maxTotalChars: 500, timeoutMs: 100 },
      },
    ),
    /PDF extraction exceeded the 100 ms processing limit/i,
  );
  assert.equal(fake.state().destroyed, true);
});

test("Entity Core refuses password-protected PDFs and destroys the worker", async () => {
  const fake = makeRuntime([], { passwordOnLoad: true });
  const bytes = encoder.encode("%PDF");
  await assert.rejects(
    () => analyzeEntityDocument(
      { name: "encrypted.pdf", size: bytes.length, bytes },
      { pdfjsLoader: async () => fake.runtime },
    ),
    /Password-protected PDFs are not supported/i,
  );
  assert.equal(fake.state().destroyed, true);
});

test("the production PDF loader bundles the matching local PDF.js worker and uses no CDN", async () => {
  const parser = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-pdf-parser.ts", import.meta.url), "utf8",
  );
  assert.match(parser, /import\("pdfjs-dist"\)/);
  assert.match(parser, /import\("pdfjs-dist\/build\/pdf\.worker\.mjs\?url"\)/);
  assert.match(parser, /GlobalWorkerOptions\.workerSrc = worker\.default/);
  assert.doesNotMatch(parser, /https?:\/\/|unpkg|jsdelivr|cdnjs/i);
});

test("Entity Core exposes the PDF size gate and extraction warnings in the pending attachment UI", async () => {
  const [chat, css] = await Promise.all([
    (await import("node:fs/promises")).readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    (await import("node:fs/promises")).readFile(new URL("../src/entity-core-chat.css", import.meta.url), "utf8"),
  ]);
  assert.ok(chat.includes("const pdfFile = /\\.pdf$/i.test(file.name)"));
  assert.match(chat, /ENTITY_DOCUMENT_LIMITS\.maxPdfFileBytes/);
  assert.match(chat, /application\/pdf/);
  assert.match(chat, /file\.pdfProfile\.extractedPageCount/);
  assert.match(chat, /file\.warnings\.slice\(0, 2\)/);
  assert.match(chat, /entity-chat-file-warning/);
  assert.match(css, /\.entity-chat-file-warning/);
});


test("Entity Core defers PDF and Office parser modules until the matching document type is uploaded", async () => {
  const dispatcher = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-core-documents.ts", import.meta.url), "utf8",
  );
  assert.match(dispatcher, /import\("\.\/entity-pdf-parser\.ts"\)/);
  assert.match(dispatcher, /import\("\.\/entity-office-parser\.ts"\)/);
  assert.doesNotMatch(dispatcher, /^import\s+\{[^}]*analyzeEntityPdfDocument[^}]*\}\s+from/m);
  assert.doesNotMatch(dispatcher, /^import\s+\{[^}]*analyzeEntityOfficeDocument[^}]*\}\s+from/m);
  assert.match(dispatcher, /if \(isOffice\)\s*\{\s*return import/);
  assert.match(dispatcher, /if \(isPdf\)\s*\{\s*return import/);
});
