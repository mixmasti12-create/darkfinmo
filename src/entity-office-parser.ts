import { parseCsv } from "./tabular-csv.js";
import { profileDataset } from "./dataset-profile.js";

const MAX_ARCHIVE_ENTRIES = 2_000;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 24 * 1024 * 1024;
const MAX_ARCHIVE_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_XML_BYTES = 4 * 1024 * 1024;
const MAX_WORKBOOK_SHEETS = 5;
const MAX_WORKBOOK_CELLS = 20_000;
const MAX_SHEET_ROWS = 1_000;
const MAX_SHEET_COLUMNS = 32;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_SIGNATURE = 0x04034b50;

type ZipEntry = {
  path: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

export type EntityOfficeKind = "word" | "spreadsheet";
export type EntityOfficeProfile = {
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
export type EntityOfficeAnalysis = {
  kind: EntityOfficeKind;
  content: string;
  warnings: string[];
  csvProfile?: EntityOfficeProfile;
};

function readUint16(view: DataView, offset: number): number {
  if (offset < 0 || offset + 2 > view.byteLength) throw new Error("The Office archive is truncated.");
  return view.getUint16(offset, true);
}
function readUint32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) throw new Error("The Office archive is truncated.");
  return view.getUint32(offset, true);
}
function decodeUtf8(bytes: Uint8Array, label: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new Error(label + " is not valid UTF-8.");
  }
}

function findEndOfCentralDirectory(bytes: Uint8Array, view: DataView): number {
  if (bytes.byteLength < 22) throw new Error("The selected Office file is not a valid ZIP-based .docx or .xlsx archive.");
  const minimum = Math.max(0, bytes.byteLength - 22 - 65_535);
  for (let offset = bytes.byteLength - 22; offset >= minimum; offset -= 1) {
    if (offset + 22 <= bytes.byteLength && readUint32(view, offset) === ZIP_EOCD_SIGNATURE) {
      const commentLength = readUint16(view, offset + 20);
      if (offset + 22 + commentLength === bytes.byteLength) return offset;
    }
  }
  throw new Error("The selected Office file is not a valid ZIP-based .docx or .xlsx archive.");
}

function safeArchivePath(raw: string): string {
  const path = raw.replace(/\\/g, "/");
  if (!path || path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("\0")) {
    throw new Error("The Office archive contains an unsafe file path.");
  }
  const segments = path.split("/");
  if (segments.some((segment) => segment === "..")) throw new Error("The Office archive contains a path traversal entry.");
  return segments.filter((segment) => segment && segment !== ".").join("/");
}

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(bytes, view);
  const diskNumber = readUint16(view, eocd + 4);
  const centralDisk = readUint16(view, eocd + 6);
  const diskEntries = readUint16(view, eocd + 8);
  const totalEntries = readUint16(view, eocd + 10);
  const centralSize = readUint32(view, eocd + 12);
  const centralOffset = readUint32(view, eocd + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) {
    throw new Error("Multi-disk Office archives are not supported.");
  }
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error("ZIP64 Office files are not supported in this browser-local intake.");
  }
  if (totalEntries < 1 || totalEntries > MAX_ARCHIVE_ENTRIES
    || centralOffset + centralSize > eocd || centralOffset + centralSize > bytes.byteLength) {
    throw new Error("The Office archive exceeds the supported entry or directory limits.");
  }

  const entries = new Map<string, ZipEntry>();
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (readUint32(view, offset) !== ZIP_CENTRAL_SIGNATURE) throw new Error("The Office archive directory is malformed.");
    const flags = readUint16(view, offset + 8);
    const method = readUint16(view, offset + 10);
    const compressedSize = readUint32(view, offset + 20);
    const uncompressedSize = readUint32(view, offset + 24);
    const nameLength = readUint16(view, offset + 28);
    const extraLength = readUint16(view, offset + 30);
    const commentLength = readUint16(view, offset + 32);
    const diskStart = readUint16(view, offset + 34);
    const localHeaderOffset = readUint32(view, offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (diskStart !== 0 || end > centralOffset + centralSize || end > bytes.byteLength
      || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new Error("The Office archive uses an unsupported ZIP64 or split-file entry.");
    }
    if (flags & 0x0001) throw new Error("Password-protected Office files cannot be read by Entity Core.");
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
    const rawName = decodeUtf8(nameBytes, "An Office archive entry name");
    const path = safeArchivePath(rawName);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES || uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) {
      throw new Error("The Office archive expands beyond the safe local extraction limit.");
    }
    if (!path.endsWith("/") && entries.has(path)) throw new Error("The Office archive contains a duplicate file path.");
    if (!path.endsWith("/")) entries.set(path, {
      path, flags, method, compressedSize, uncompressedSize, localHeaderOffset,
    });
    offset = end;
  }
  if (offset !== centralOffset + centralSize) throw new Error("The Office archive directory length is inconsistent.");
  return entries;
}

async function extractZipEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  if (entry.uncompressedSize > MAX_XML_BYTES) throw new Error("An Office XML part exceeds the local extraction limit.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = entry.localHeaderOffset;
  if (readUint32(view, header) !== ZIP_LOCAL_SIGNATURE) throw new Error("The Office archive contains a malformed local header.");
  const localFlags = readUint16(view, header + 6);
  const localMethod = readUint16(view, header + 8);
  const nameLength = readUint16(view, header + 26);
  const extraLength = readUint16(view, header + 28);
  if ((localFlags & 0x0001) || localMethod !== entry.method) throw new Error("The Office archive entry flags are inconsistent.");
  const start = header + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (start < 0 || end > bytes.byteLength) throw new Error("The Office archive entry is truncated.");
  const compressed = bytes.subarray(start, end);
  let extracted: Uint8Array;
  if (entry.method === 0) {
    extracted = new Uint8Array(compressed);
  } else if (entry.method === 8) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("This browser does not support safe local Office document decompression.");
    }
    try {
      const stream = new Blob([compressed.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > entry.uncompressedSize || total > MAX_XML_BYTES) {
          await reader.cancel();
          throw new Error("The Office archive expanded beyond its declared extraction limit.");
        }
        chunks.push(part.value);
      }
      extracted = new Uint8Array(total);
      let cursor = 0;
      for (const chunk of chunks) {
        extracted.set(chunk, cursor);
        cursor += chunk.byteLength;
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("extraction limit")) throw error;
      throw new Error("An Office document part could not be decompressed safely.");
    }
  } else {
    throw new Error("This Office archive uses an unsupported compression method.");
  }
  if (extracted.byteLength !== entry.uncompressedSize) throw new Error("The Office archive entry length is inconsistent.");
  return decodeUtf8(extracted, "An Office document part");
}

function findXmlBlocks(xml: string, localName: string): Array<{ attributes: string; content: string }> {
  const prefix = "(?:[A-Za-z_][\\w.-]*:)?";
  const pattern = new RegExp("<" + prefix + localName + "\\b([^>]*?)(?:\\/\\s*>|>([\\s\\S]*?)</" + prefix + localName + "\\s*>)", "gi");
  const output: Array<{ attributes: string; content: string }> = [];
  for (const match of xml.matchAll(pattern)) output.push({ attributes: match[1] ?? "", content: match[2] ?? "" });
  return output;
}

function xmlAttribute(attributes: string, name: string): string | null {
  const doubleQuoted = attributes.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*\"([^\"]*)\"", "i"));
  const singleQuoted = attributes.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*'([^']*)'", "i"));
  const match = doubleQuoted ?? singleQuoted;
  return match ? decodeXmlText(match[1]) : null;
}

function decodeXmlText(value: string): string {
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(value)) {
    throw new Error("An Office document contains an unsupported XML entity.");
  }
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (entity) => {
    if (entity === "&amp;") return "&";
    if (entity === "&lt;") return "<";
    if (entity === "&gt;") return ">";
    if (entity === "&quot;") return '"';
    if (entity === "&apos;") return "'";
    const hexadecimal = entity.startsWith("&#x") || entity.startsWith("&#X");
    const digits = entity.slice(hexadecimal ? 3 : 2, -1);
    const codePoint = Number.parseInt(digits, hexadecimal ? 16 : 10);
    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff
      || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      throw new Error("An Office document contains an invalid XML character reference.");
    }
    return String.fromCodePoint(codePoint);
  });
}

function assertSafeXml(xml: string, partName: string): void {
  if (new TextEncoder().encode(xml).byteLength > MAX_XML_BYTES) throw new Error(partName + " exceeds the XML size limit.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error(partName + " contains a DTD or entity declaration and was rejected.");
}

function xmlText(xml: string): string {
  const textPattern = /<(?:[A-Za-z_][\w.-]*:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t\s*>/gi;
  return [...xml.matchAll(textPattern)].map((match) => decodeXmlText(match[1] ?? "")).join("");
}

function parseWordDocument(xml: string): string {
  assertSafeXml(xml, "Word document");
  const paragraphs = findXmlBlocks(xml, "p");
  const extracted = paragraphs.map((paragraph) => xmlText(paragraph.content)).filter((value) => value.trim());
  const content = extracted.join("\n").trim();
  if (!content) throw new Error("The Word document contains no readable text. Image-only documents need OCR, which is not enabled.");
  return content;
}

function normalizeWorkbookTarget(target: string): string {
  if (!target || target.includes("\\") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) {
    throw new Error("The workbook contains an unsupported worksheet relationship.");
  }
  const raw = target.startsWith("/") ? target.slice(1) : "xl/" + target;
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new Error("The workbook contains an unsafe worksheet path.");
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const path = parts.join("/");
  if (!path.startsWith("xl/worksheets/") || !path.endsWith(".xml")) {
    throw new Error("The workbook contains a worksheet outside the supported Office worksheet directory.");
  }
  return path;
}

function columnIndex(reference: string): number | null {
  const match = reference.match(/^([A-Z]{1,3})[1-9][0-9]*$/i);
  if (!match) return null;
  let result = 0;
  for (const character of match[1].toUpperCase()) result = result * 26 + character.charCodeAt(0) - 64;
  return result - 1;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

function analyzeSheet(name: string, xml: string, sharedStrings: string[], remainingCells: number): {
  text: string;
  csvProfile: EntityOfficeProfile;
  cellsRead: number;
  formulasPresent: boolean;
  truncated: boolean;
} {
  assertSafeXml(xml, "Spreadsheet worksheet");
  const rows = findXmlBlocks(xml, "row");
  const matrix: string[][] = [];
  let cellsRead = 0;
  let formulasPresent = false;
  let truncated = false;
  const rowLimit = Math.min(MAX_SHEET_ROWS, rows.length);
  for (let rowIndex = 0; rowIndex < rowLimit; rowIndex += 1) {
    const rowCells = findXmlBlocks(rows[rowIndex].content, "c");
    const values: string[] = [];
    for (const cell of rowCells) {
      if (cellsRead >= remainingCells) {
        truncated = true;
        break;
      }
      const reference = xmlAttribute(cell.attributes, "r") ?? "";
      const index = columnIndex(reference);
      if (index === null || index >= MAX_SHEET_COLUMNS) {
        truncated = true;
        continue;
      }
      while (values.length <= index) values.push("");
      const type = xmlAttribute(cell.attributes, "t") ?? "";
      const valueBlock = findXmlBlocks(cell.content, "v")[0]?.content ?? "";
      let value = decodeXmlText(valueBlock);
      if (type === "s") {
        const sharedIndex = Number(value);
        if (!Number.isInteger(sharedIndex) || sharedIndex < 0 || sharedIndex >= sharedStrings.length) {
          throw new Error("The workbook references a missing shared string.");
        }
        value = sharedStrings[sharedIndex];
      } else if (type === "inlineStr") {
        value = xmlText(findXmlBlocks(cell.content, "is")[0]?.content ?? cell.content);
      } else if (type === "b") {
        value = value === "1" ? "TRUE" : value === "0" ? "FALSE" : value;
      }
      if (findXmlBlocks(cell.content, "f").length) formulasPresent = true;
      values[index] = value;
      cellsRead += 1;
    }
    matrix.push(values);
    if (truncated) break;
  }
  if (rows.length > MAX_SHEET_ROWS) truncated = true;
  if (!matrix.length || !matrix.some((row) => row.some((value) => value !== ""))) {
    throw new Error("Worksheet " + name + " contains no readable cell values.");
  }
  const csv = matrix.map((row) => row.map(csvCell).join(",")).join("\n");
  const dataset = parseCsv(csv, {
    maxRows: MAX_SHEET_ROWS,
    maxColumns: MAX_SHEET_COLUMNS,
    maxCells: MAX_WORKBOOK_CELLS,
  });
  const profile = profileDataset(dataset);
  const summary = [
    "Sheet: " + name,
    "Data rows: " + profile.rowCount,
    "Columns: " + profile.columnCount,
    "Missing cells: " + profile.missingCellCount,
    "Duplicate rows: " + profile.duplicateRowCount,
    "Column profile:",
    ...profile.columns.map((column) => "- " + column.name + ": " + column.type +
      "; missing=" + column.missingCount +
      "; unique=" + column.uniqueCount +
      (column.outlierCount ? "; possible outliers=" + column.outlierCount : "")),
    "Sample rows (preview only):",
    ...dataset.rows.slice(0, 8).map((row, index) =>
      "Row " + (index + 1) + ": " + dataset.headers.map((header, column) =>
        header + "=" + String(row[column] ?? "").slice(0, 100),
      ).join(" | "),
    ),
  ].join("\n");
  return {
    text: summary,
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
    cellsRead,
    formulasPresent,
    truncated,
  };
}

async function parseSpreadsheet(bytes: Uint8Array, fileName: string, entries: Map<string, ZipEntry>): Promise<EntityOfficeAnalysis> {
  const workbookEntry = entries.get("xl/workbook.xml");
  const relationshipsEntry = entries.get("xl/_rels/workbook.xml.rels");
  if (!workbookEntry || !relationshipsEntry) throw new Error("The XLSX workbook manifest is missing.");
  const workbookXml = await extractZipEntry(bytes, workbookEntry);
  const relationshipsXml = await extractZipEntry(bytes, relationshipsEntry);
  assertSafeXml(workbookXml, "Workbook manifest");
  assertSafeXml(relationshipsXml, "Workbook relationships");
  const relationTargets = new Map<string, string>();
  for (const relation of findXmlBlocks(relationshipsXml, "Relationship")) {
    const id = xmlAttribute(relation.attributes, "Id");
    const target = xmlAttribute(relation.attributes, "Target");
    const targetMode = xmlAttribute(relation.attributes, "TargetMode");
    if (id && target && targetMode !== "External") relationTargets.set(id, normalizeWorkbookTarget(target));
  }
  const workbookSheets = findXmlBlocks(workbookXml, "sheet");
  if (!workbookSheets.length) throw new Error("The XLSX workbook has no worksheets.");
  const sharedStringsEntry = entries.get("xl/sharedStrings.xml");
  const sharedStringsXml = sharedStringsEntry ? await extractZipEntry(bytes, sharedStringsEntry) : "";
  if (sharedStringsXml) assertSafeXml(sharedStringsXml, "Workbook shared strings");
  const sharedStrings = sharedStringsXml
    ? findXmlBlocks(sharedStringsXml, "si").map((item) => xmlText(item.content))
    : [];
  const selectedSheets = workbookSheets.slice(0, MAX_WORKBOOK_SHEETS);
  const warnings: string[] = [];
  if (workbookSheets.length > MAX_WORKBOOK_SHEETS) {
    warnings.push("Only the first " + MAX_WORKBOOK_SHEETS + " workbook sheets were included in this local analysis.");
  }
  let remainingCells = MAX_WORKBOOK_CELLS;
  let formulasPresent = false;
  let truncated = false;
  const output: string[] = ["Excel workbook: " + fileName, "Worksheets available: " + workbookSheets.length];
  let firstProfile: EntityOfficeProfile | undefined;
  let included = 0;
  for (const sheet of selectedSheets) {
    const sheetName = xmlAttribute(sheet.attributes, "name") || "Worksheet " + (included + 1);
    const relationId = xmlAttribute(sheet.attributes, "r:id") || xmlAttribute(sheet.attributes, "id");
    const target = relationId ? relationTargets.get(relationId) : null;
    if (!target) {
      warnings.push("Worksheet " + sheetName + " was skipped because its internal relationship could not be resolved.");
      continue;
    }
    const worksheetEntry = entries.get(target);
    if (!worksheetEntry) {
      warnings.push("Worksheet " + sheetName + " was skipped because its XML part is missing.");
      continue;
    }
    const worksheetXml = await extractZipEntry(bytes, worksheetEntry);
    const analysis = analyzeSheet(sheetName, worksheetXml, sharedStrings, remainingCells);
    remainingCells -= analysis.cellsRead;
    if (!firstProfile) firstProfile = analysis.csvProfile;
    if (analysis.formulasPresent) formulasPresent = true;
    if (analysis.truncated) truncated = true;
    output.push(analysis.text);
    included += 1;
    if (remainingCells <= 0) {
      warnings.push("The workbook reached the " + MAX_WORKBOOK_CELLS.toLocaleString("en-IN") + "-cell local parsing limit.");
      break;
    }
  }
  if (!included) throw new Error("No readable worksheets were found in the XLSX file.");
  if (formulasPresent) warnings.push("Formula cells use their saved cached values only. DarkFinMo does not calculate spreadsheet formulas.");
  warnings.push("Excel date serials and number formats are preserved as raw cell values; formatting is not reconstructed.");
  if (truncated) warnings.push("One or more worksheets were limited to the first " + MAX_SHEET_ROWS + " rows and " + MAX_SHEET_COLUMNS + " columns.");
  return {
    kind: "spreadsheet",
    content: output.join("\n\n"),
    warnings,
    ...(firstProfile ? { csvProfile: firstProfile } : {}),
  };
}

async function parseWord(bytes: Uint8Array, entries: Map<string, ZipEntry>): Promise<EntityOfficeAnalysis> {
  const documentEntry = entries.get("word/document.xml");
  if (!documentEntry) throw new Error("The DOCX file does not contain a Word document part.");
  const xml = await extractZipEntry(bytes, documentEntry);
  return {
    kind: "word",
    content: "Word document text:\n" + parseWordDocument(xml),
    warnings: [
      "Text was extracted locally. Page layout, images, charts, comments, headers and footers are not included.",
    ],
  };
}

export async function analyzeEntityOfficeDocument(input: {
  name: string;
  bytes: Uint8Array;
}): Promise<EntityOfficeAnalysis> {
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0) throw new Error("The selected Office file is empty.");
  if (input.bytes.byteLength > 5 * 1024 * 1024) throw new Error("Office documents must be no larger than 5 MiB.");
  const extension = input.name.toLowerCase().split(".").at(-1);
  if (extension !== "docx" && extension !== "xlsx") throw new Error("Only modern .docx and .xlsx Office files are supported. Legacy .doc/.xls, macros and PDF are not parsed.");
  const entries = readZipDirectory(input.bytes);
  return extension === "docx" ? parseWord(input.bytes, entries) : parseSpreadsheet(input.bytes, input.name, entries);
}
