export interface EntityPdfProfile {
  pageCount: number;
  extractedPageCount: number;
  pagesWithoutSelectableText: number;
  extractedCharacters: number;
  truncatedPages: number;
}

export interface EntityPdfAnalysis {
  content: string;
  warnings: string[];
  profile: EntityPdfProfile;
}

interface PdfJsTextItem {
  str?: unknown;
  hasEOL?: unknown;
}
interface PdfJsPage {
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup?(): void | boolean;
}
interface PdfJsDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPage>;
  cleanup?(): Promise<unknown> | unknown;
}
interface PdfJsLoadingTask {
  promise: Promise<PdfJsDocument>;
  onPassword?: (updatePassword: (password: string) => void, reason: number) => void;
  destroy(): Promise<void>;
}
interface PdfJsRuntime {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: {
    data: Uint8Array;
    isEvalSupported: false;
    enableXfa: false;
    useWasm: false;
    disableAutoFetch: true;
    disableStream: true;
    stopAtErrors: true;
  }): PdfJsLoadingTask;
}

export type EntityPdfRuntimeLoader = () => Promise<PdfJsRuntime>;

export interface EntityPdfParserLimits {
  maxPages: number;
  maxPageTextItems: number;
  maxPageChars: number;
  maxTotalChars: number;
  timeoutMs: number;
}

async function loadBrowserPdfJs(): Promise<PdfJsRuntime> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs as unknown as PdfJsRuntime;
}

function normalizePageText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

/**
 * Extracts selectable text only. The caller supplies local bytes; this module
 * never accepts a URL, enables PDF scripting, renders pages or invokes OCR.
 */
export async function analyzeEntityPdfDocument(
  input: { name: string; bytes: Uint8Array },
  limits: EntityPdfParserLimits,
  loadRuntime: EntityPdfRuntimeLoader = loadBrowserPdfJs,
): Promise<EntityPdfAnalysis> {
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0) {
    throw new Error("The selected PDF is empty or could not be read.");
  }
  if (!Number.isInteger(limits.maxPages) || limits.maxPages < 1
    || !Number.isInteger(limits.maxPageTextItems) || limits.maxPageTextItems < 1
    || !Number.isInteger(limits.maxPageChars) || limits.maxPageChars < 1
    || !Number.isInteger(limits.maxTotalChars) || limits.maxTotalChars < 1
    || !Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 100) {
    throw new Error("The PDF extraction safety limits are invalid.");
  }

  const runtime = await loadRuntime();
  const loadingTask = runtime.getDocument({
    data: input.bytes.slice(),
    isEvalSupported: false,
    enableXfa: false,
    useWasm: false,
    disableAutoFetch: true,
    disableStream: true,
    stopAtErrors: true,
  });

  let passwordRequested = false;
  let timeoutReached = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let destroyPromise: Promise<void> | undefined;
  let loadedDocument: PdfJsDocument | undefined;
  const destroy = () => {
    destroyPromise ??= loadingTask.destroy().catch(() => undefined);
    return destroyPromise;
  };
  loadingTask.onPassword = () => {
    passwordRequested = true;
    void destroy();
  };

  let rejectTimeout!: (error: Error) => void;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    rejectTimeout = reject;
  });
  const timeoutError = () => {
    timeoutReached = true;
    void destroy();
    rejectTimeout(new Error("PDF extraction exceeded the " + limits.timeoutMs.toLocaleString("en-IN") + " ms processing limit. Try a smaller or simpler PDF."));
  };
  timeoutHandle = setTimeout(timeoutError, limits.timeoutMs);

  const withinDeadline = <T,>(promise: Promise<T>): Promise<T> => Promise.race([promise, timeoutPromise]);
  try {
    const document = await withinDeadline(loadingTask.promise);
    loadedDocument = document;
    if (!Number.isSafeInteger(document.numPages) || document.numPages < 1) {
      throw new Error("The PDF does not contain any readable pages.");
    }
    if (document.numPages > limits.maxPages) {
      throw new Error("This PDF has " + document.numPages + " pages; Entity Core supports up to " + limits.maxPages + (limits.maxPages === 1 ? " page" : " pages") + " per attachment.");
    }

    const sections: string[] = [];
    const warnings: string[] = [];
    let pagesWithoutSelectableText = 0;
    let truncatedPages = 0;
    let extractedPageCount = 0;
    let extractedCharacters = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      if (extractedCharacters >= limits.maxTotalChars) {
        truncatedPages = Math.max(truncatedPages, document.numPages - pageNumber + 1);
        warnings.push("Extraction stopped at the " + limits.maxTotalChars.toLocaleString("en-IN") + " character PDF text limit; " + truncatedPages + " later page(s) were not read.");
        break;
      }

      const page = await withinDeadline(document.getPage(pageNumber));
      try {
        const textContent = await withinDeadline(page.getTextContent());
        let pageText = "";
        let itemCount = 0;
        let itemLimitReached = false;
        let pageLimitReached = false;
        let totalLimitReached = false;

        for (const rawItem of textContent.items) {
          itemCount += 1;
          if (itemCount > limits.maxPageTextItems) {
            itemLimitReached = true;
            break;
          }
          const item = rawItem as PdfJsTextItem;
          if (typeof item.str !== "string" || !item.str) continue;
          const value = item.str.replace(/[\u0000-\u001f\u007f]/g, " ");
          const separator = item.hasEOL === true ? "\n" : " ";
          const remaining = limits.maxPageChars - pageText.length;
          if (remaining <= 0) {
            pageLimitReached = true;
            break;
          }
          const addition = (pageText ? separator : "") + value;
          if (addition.length > remaining) {
            pageText += addition.slice(0, remaining);
            pageLimitReached = true;
            break;
          }
          pageText += addition;
        }

        pageText = normalizePageText(pageText);
        if (!pageText) {
          pagesWithoutSelectableText += 1;
        } else {
          const header = "Page " + pageNumber + "\n";
          const available = Math.max(0, limits.maxTotalChars - extractedCharacters - header.length - 2);
          if (available <= 0) {
            truncatedPages = document.numPages - pageNumber + 1;
            warnings.push("Extraction stopped at the " + limits.maxTotalChars.toLocaleString("en-IN") + " character PDF text limit.");
            break;
          }
          if (pageText.length > available) {
            pageText = pageText.slice(0, available);
            pageLimitReached = true;
            totalLimitReached = true;
            truncatedPages = document.numPages - pageNumber + 1;
          }
          if (pageText) {
            sections.push(header + pageText);
            extractedPageCount += 1;
            extractedCharacters += header.length + pageText.length + 2;
          }
        }

        if (totalLimitReached) {
          warnings.push("PDF extraction reached the total " + limits.maxTotalChars.toLocaleString("en-IN") + " character context limit.");
        } else if (itemLimitReached || pageLimitReached) {
          warnings.push("Page " + pageNumber + " text was capped by the per-page extraction limit.");
          truncatedPages = Math.max(truncatedPages, document.numPages - pageNumber + 1);
        }
      } finally {
        try { page.cleanup?.(); } catch { /* The worker is destroyed in the outer finally. */ }
      }
    }

    if (extractedPageCount === 0) {
      throw new Error("This PDF contains no selectable text and appears to be scanned or image-only. OCR is not supported yet.");
    }
    if (pagesWithoutSelectableText > 0) {
      warnings.push(pagesWithoutSelectableText + " page(s) contained no selectable text; scanned pages and image text were not OCR-processed.");
    }
    if (truncatedPages > 0 && !warnings.some((warning) => warning.includes("later page(s) were not read"))) {
      warnings.push("The PDF analysis was truncated before all pages were extracted.");
    }

    const content = sections.join("\n\n");
    return {
      content,
      warnings: [...new Set(warnings)],
      profile: {
        pageCount: document.numPages,
        extractedPageCount,
        pagesWithoutSelectableText,
        extractedCharacters: content.length,
        truncatedPages,
      },
    };
  } catch (error) {
    if (passwordRequested) {
      throw new Error("Password-protected PDFs are not supported. Remove the password and select the file again.");
    }
    if (timeoutReached) {
      throw new Error("PDF extraction exceeded the " + limits.timeoutMs.toLocaleString("en-IN") + " ms processing limit. Try a smaller or simpler PDF.");
    }
    if (error instanceof Error && (
      error.message.includes("pages; Entity Core supports")
      || error.message.includes("no selectable text")
      || error.message.includes("character PDF text limit")
      || error.message.includes("per-page extraction limit")
    )) throw error;
    throw new Error("Entity Core could not safely read this PDF. It may be corrupt, encrypted or use an unsupported feature.");
  } finally {
    try {
      if (loadedDocument?.cleanup) {
        await Promise.race([Promise.resolve(loadedDocument.cleanup()), timeoutPromise]);
      }
    } catch { /* Release document resources before destroying the worker. */ }
    try { await destroy(); } catch { /* Worker teardown is best-effort after failed parsing. */ }
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}
