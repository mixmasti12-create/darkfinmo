import { parseCsv } from "./tabular-csv.js";
import { profileDataset } from "./dataset-profile.js";
import type { EntityPdfParserLimits, EntityPdfProfile, EntityPdfRuntimeLoader } from "./entity-pdf-parser.ts";

export const ENTITY_DOCUMENT_LIMITS = Object.freeze({
  maxFileBytes: 256 * 1024,
  maxOfficeFileBytes: 5 * 1024 * 1024,
  maxPdfFileBytes: 5 * 1024 * 1024,
  maxPdfPages: 40,
  maxPdfTextItemsPerPage: 5_000,
  maxPdfPageChars: 3_000,
  maxPdfTotalChars: 7_200,
  maxPdfProcessingMs: 15_000,
  maxContentChars: 7_200,
  maxChunkChars: 900,
  maxChunks: 8,
  maxCsvRows: 1_000,
  maxCsvColumns: 32,
  maxCsvCells: 20_000,
  maxJsonLinesRows: 1_000,
  maxJsonLinesColumns: 32,
  maxJsonLinesCells: 20_000,
});

export type EntityDocumentKind = "text" | "markdown" | "csv" | "jsonl" | "source-code" | "word" | "spreadsheet" | "pdf";
export interface EntityDocumentChunk {
  title: string;
  content: string;
}
export interface EntityJsonLinesProfile {
  rowCount: number;
  profiledRowCount: number;
  columnCount: number;
  missingCellCount: number;
  fields: Array<{ name: string; types: string[]; missingCount: number }>;
}
export interface EntityDocumentAnalysis {
  fileName: string;
  kind: EntityDocumentKind;
  fileSize: number;
  preview: string;
  chunks: EntityDocumentChunk[];
  warnings: string[];
  truncated: boolean;
  jsonlProfile?: EntityJsonLinesProfile;
  pdfProfile?: EntityPdfProfile;
  csvProfile?: {
    rowCount: number;
    columnCount: number;
    missingCellCount: number;
    duplicateRowCount: number;
    columns: Array<{
      name: string;
      type: string;
      missingCount: number;
      uniqueCount: number;
      outlierCount: number;
    }>;
  };
}

function normalizeFileName(value: unknown): string {
  if (typeof value !== "string") throw new Error("A selected file name is required.");
  const normalized = value
    .replace(/[\/\\]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  if (!normalized || normalized === "." || normalized === "..") {
    throw new Error("The selected file name is not valid.");
  }
  return normalized;
}

function fileKind(fileName: string): EntityDocumentKind {
  const extension = fileName.toLowerCase().split(".").at(-1);
  if (extension === "txt") return "text";
  if (extension === "md") return "markdown";
  if (extension === "csv" || extension === "tsv") return "csv";
  if (extension === "jsonl" || extension === "ndjson") return "jsonl";
  if (extension === "docx") return "word";
  if (extension === "xlsx") return "spreadsheet";
  if (extension === "pdf") return "pdf";
  const sourceExtensions = new Set([
    "js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "json",
    "yaml", "yml", "toml", "sql", "sh", "css", "html", "xml",
    "log", "ini", "conf", "cfg", "properties", "diff", "patch", "mdx", "rst", "jsonl",
  ]);
  if (extension && sourceExtensions.has(extension)) return "source-code";
  throw new Error("Entity Core accepts only UTF-8 text/source files, .csv/.tsv data, modern .docx/.xlsx Office files, selectable-text PDF files, and .jsonl/.ndjson structured records.");
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("The selected file is not valid UTF-8. Save it as UTF-8 and try again.");
  }
}

// Source and configuration files are deliberately parsed as plain UTF-8 text.
// They are never imported, evaluated, passed to a shell or executed by Entity Core.
function splitIntoChunks(fileName: string, content: string): EntityDocumentChunk[] {
  const chunks: EntityDocumentChunk[] = [];
  const count = Math.min(
    ENTITY_DOCUMENT_LIMITS.maxChunks,
    Math.ceil(content.length / ENTITY_DOCUMENT_LIMITS.maxChunkChars),
  );
  for (let index = 0; index < count; index += 1) {
    const start = index * ENTITY_DOCUMENT_LIMITS.maxChunkChars;
    let end = Math.min(content.length, start + ENTITY_DOCUMENT_LIMITS.maxChunkChars);
    // Avoid splitting a Unicode surrogate pair between neighbouring chunks.
    if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1]) && /[\uDC00-\uDFFF]/.test(content[end])) end -= 1;
    const excerpt = content.slice(start, end).trim();
    if (!excerpt) continue;
    chunks.push({
      title: fileName + " · excerpt " + (index + 1) + "/" + count,
      content: "User-selected local file: " + fileName + "\nExcerpt " + (index + 1) + "/" + count + "\n" + excerpt,
    });
  }
  return chunks;
}

function buildCsvAnalysis(fileName: string, text: string): {
  content: string;
  csvProfile: EntityDocumentAnalysis["csvProfile"];
  warnings: string[];
} {
  const dataset = parseCsv(text, {
    maxRows: ENTITY_DOCUMENT_LIMITS.maxCsvRows,
    maxColumns: ENTITY_DOCUMENT_LIMITS.maxCsvColumns,
    maxCells: ENTITY_DOCUMENT_LIMITS.maxCsvCells,
  });
  const profile = profileDataset(dataset);
  const columnLines = profile.columns.map((column) =>
    "- " + column.name + ": " + column.type +
    "; missing=" + column.missingCount +
    "; unique=" + column.uniqueCount +
    (column.outlierCount ? "; possible outliers=" + column.outlierCount : ""),
  );
  const sampleLines = dataset.rows.slice(0, 8).map((row, index) =>
    "Row " + (index + 1) + ": " + dataset.headers.map((header, column) =>
      header + "=" + String(row[column] ?? "").slice(0, 100),
    ).join(" | "),
  );
  const content = [
    "CSV document: " + fileName,
    "Data rows: " + dataset.rowCount,
    "Columns: " + dataset.columnCount,
    "Missing cells: " + profile.missingCellCount,
    "Duplicate rows: " + profile.duplicateRowCount,
    "Detected delimiter: " + (dataset.delimiter === "\t" ? "tab" : dataset.delimiter),
    "Column profile:",
    ...columnLines,
    "First " + sampleLines.length + " data rows (preview only):",
    ...sampleLines,
    ...dataset.warnings.map((warning) => "Parser warning: " + warning),
  ].join("\n");
  return {
    content,
    csvProfile: {
      rowCount: profile.rowCount,
      columnCount: profile.columnCount,
      missingCellCount: profile.missingCellCount,
      duplicateRowCount: profile.duplicateRowCount,
      columns: profile.columns.map((column) => ({
        name: column.name,
        type: column.type,
        missingCount: column.missingCount,
        uniqueCount: column.uniqueCount,
        outlierCount: column.outlierCount,
      })),
    },
    warnings: [...dataset.warnings],
  };
}

/**
 * Parse a user-selected local file. The browser MIME value is intentionally
 * not accepted as a trust signal; extension, UTF-8 decoding, size, NUL bytes
 * and parser resource limits are checked before content is returned.
 * Nothing is uploaded or persisted by this pure function.
 */
function buildJsonLinesAnalysis(fileName: string, text: string): {
  content: string;
  profile: EntityJsonLinesProfile;
  warnings: string[];
} {
  const sourceLines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!sourceLines.length) throw new Error("The JSON Lines file contains no records.");
  const warnings: string[] = [];
  const lines = sourceLines.slice(0, ENTITY_DOCUMENT_LIMITS.maxJsonLinesRows);
  if (sourceLines.length > lines.length) {
    warnings.push("Only the first " + lines.length.toLocaleString("en-IN") + " JSON Lines records were profiled.");
  }
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    let value: unknown;
    try {
      value = JSON.parse(lines[index]);
    } catch {
      throw new Error("JSON Lines record " + (index + 1) + " is not valid JSON.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("JSON Lines record " + (index + 1) + " must be a JSON object.");
    }
    rows.push(value as Record<string, unknown>);
  }

  const fieldCounts = new Map<string, { count: number; types: Set<string> }>();
  let cellsSeen = 0;
  let profiledRowCount = 0;
  for (const row of rows) {
    if (cellsSeen >= ENTITY_DOCUMENT_LIMITS.maxJsonLinesCells) {
      warnings.push("Field profiling stopped at the " + ENTITY_DOCUMENT_LIMITS.maxJsonLinesCells.toLocaleString("en-IN") + " cell limit.");
      break;
    }
    profiledRowCount += 1;
    const fields = Object.keys(row);
    for (const key of fields) {
      if (!fieldCounts.has(key) && fieldCounts.size >= ENTITY_DOCUMENT_LIMITS.maxJsonLinesColumns) {
        if (!warnings.some((warning) => warning.startsWith("Fields beyond the first "))) {
          warnings.push("Fields beyond the first " + ENTITY_DOCUMENT_LIMITS.maxJsonLinesColumns + " unique names were omitted from the profile.");
        }
        continue;
      }
      const entry = fieldCounts.get(key) ?? { count: 0, types: new Set<string>() };
      entry.count += 1;
      const value = row[key];
      entry.types.add(value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
      fieldCounts.set(key, entry);
      cellsSeen += 1;
    }
  }
  const fields = [...fieldCounts.entries()].map(([name, entry]) => ({
    name,
    types: [...entry.types].sort(),
    missingCount: profiledRowCount - entry.count,
  }));
  const sample = rows.slice(0, 8).map((row, rowIndex) => {
    const values = fields.slice(0, 12).map((field) => {
      const value = row[field.name];
      const preview = value === undefined ? "(missing)" : JSON.stringify(value);
      return field.name + "=" + String(preview ?? "null").slice(0, 140);
    });
    return "Record " + (rowIndex + 1) + ": " + values.join(" | ");
  });
  const content = [
    "JSON Lines document: " + fileName,
    "Records profiled: " + rows.length,
    "Fields profiled: " + fields.length,
    "Field profile:",
    ...fields.map((field) => "- " + field.name + ": type(s)=" + field.types.join("/") + "; missing=" + field.missingCount),
    "First " + sample.length + " records (preview only):",
    ...sample,
    ...warnings.map((warning) => "Parser warning: " + warning),
    "Nested objects and arrays are summarized as JSON values; no code or embedded expressions were executed.",
  ].join("\n");
  return {
    content,
    profile: {
      rowCount: rows.length,
      profiledRowCount,
      columnCount: fields.length,
      missingCellCount: fields.reduce((sum, field) => sum + field.missingCount, 0),
      fields,
    },
    warnings,
  };
}

function finalizeEntityDocumentAnalysis(
  fileName: string,
  kind: EntityDocumentKind,
  fileSize: number,
  contentInput: string,
  warningsInput: string[],
  csvProfile?: EntityDocumentAnalysis["csvProfile"],
  jsonlProfile?: EntityDocumentAnalysis["jsonlProfile"],
  pdfProfile?: EntityPdfProfile,
): EntityDocumentAnalysis {
  let extracted = contentInput;
  const warnings = [...warningsInput];
  const truncated = extracted.length > ENTITY_DOCUMENT_LIMITS.maxContentChars;
  if (truncated) {
    extracted = extracted.slice(0, ENTITY_DOCUMENT_LIMITS.maxContentChars);
    warnings.push("The document analysis context was capped at " + ENTITY_DOCUMENT_LIMITS.maxContentChars.toLocaleString("en-IN") + " characters.");
  }
  const chunks = splitIntoChunks(fileName, extracted);
  if (!chunks.length) throw new Error("The selected file did not contain enough readable content for analysis.");
  return {
    fileName,
    kind,
    fileSize,
    preview: extracted.slice(0, 1_400),
    chunks,
    warnings,
    truncated,
    ...(csvProfile ? { csvProfile } : {}),
    ...(jsonlProfile ? { jsonlProfile } : {}),
    ...(pdfProfile ? { pdfProfile } : {}),
  };
}

export function analyzeEntityDocument(
  input: { name: string; size: number; bytes: Uint8Array },
  dependencies: { pdfjsLoader?: EntityPdfRuntimeLoader; pdfLimits?: Partial<EntityPdfParserLimits> } = {},
): EntityDocumentAnalysis | Promise<EntityDocumentAnalysis> {
  const fileName = normalizeFileName(input?.name);
  const kind = fileKind(fileName);
  const isOffice = kind === "word" || kind === "spreadsheet";
  const isPdf = kind === "pdf";
  const fileLimit = isOffice
    ? ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes
    : isPdf
      ? ENTITY_DOCUMENT_LIMITS.maxPdfFileBytes
      : ENTITY_DOCUMENT_LIMITS.maxFileBytes;
  if (!Number.isSafeInteger(input.size) || input.size <= 0 || input.size > fileLimit) {
    throw new Error(isOffice
      ? "Choose a non-empty Office file no larger than 5 MiB."
      : isPdf
        ? "Choose a non-empty PDF no larger than 5 MiB."
        : "Choose a non-empty text or CSV file no larger than 256 KiB.");
  }
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength !== input.size) {
    throw new Error("The selected file could not be read consistently.");
  }

  if (isOffice) {
    return import("./entity-office-parser.ts").then(({ analyzeEntityOfficeDocument }) =>
      analyzeEntityOfficeDocument({ name: fileName, bytes: input.bytes })).then((office) =>
      finalizeEntityDocumentAnalysis(fileName, kind, input.size, office.content, office.warnings, office.csvProfile));
  }

  if (isPdf) {
    return import("./entity-pdf-parser.ts").then(({ analyzeEntityPdfDocument }) =>
      analyzeEntityPdfDocument({
        name: fileName,
        bytes: input.bytes,
      }, {
        maxPages: dependencies.pdfLimits?.maxPages ?? ENTITY_DOCUMENT_LIMITS.maxPdfPages,
        maxPageTextItems: dependencies.pdfLimits?.maxPageTextItems ?? ENTITY_DOCUMENT_LIMITS.maxPdfTextItemsPerPage,
        maxPageChars: dependencies.pdfLimits?.maxPageChars ?? ENTITY_DOCUMENT_LIMITS.maxPdfPageChars,
        maxTotalChars: dependencies.pdfLimits?.maxTotalChars ?? ENTITY_DOCUMENT_LIMITS.maxPdfTotalChars,
        timeoutMs: dependencies.pdfLimits?.timeoutMs ?? ENTITY_DOCUMENT_LIMITS.maxPdfProcessingMs,
      }, dependencies.pdfjsLoader)).then((pdf) =>
      finalizeEntityDocumentAnalysis(fileName, kind, input.size, pdf.content, pdf.warnings, undefined, undefined, pdf.profile));
  }

  const warnings: string[] = [];
  const decoded = decodeUtf8(input.bytes).replace(/^\uFEFF/, "");
  if (decoded.includes("\u0000")) throw new Error("The selected file contains binary NUL bytes and is not accepted.");
  const normalized = decoded.replace(/\r\n?/g, "\n")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .trim();
  if (!normalized) throw new Error("The selected file contains no readable text.");
  let extracted = normalized;
  let csvProfile: EntityDocumentAnalysis["csvProfile"];
  let jsonlProfile: EntityDocumentAnalysis["jsonlProfile"];
  if (kind === "csv") {
    const csv = buildCsvAnalysis(fileName, normalized);
    extracted = csv.content;
    csvProfile = csv.csvProfile;
    warnings.push(...csv.warnings);
  } else if (kind === "jsonl") {
    const jsonl = buildJsonLinesAnalysis(fileName, normalized);
    extracted = jsonl.content;
    jsonlProfile = jsonl.profile;
    warnings.push(...jsonl.warnings);
  }
  return finalizeEntityDocumentAnalysis(fileName, kind, input.size, extracted, warnings, csvProfile, jsonlProfile);
}
