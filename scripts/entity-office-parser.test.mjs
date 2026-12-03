import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { analyzeEntityDocument, ENTITY_DOCUMENT_LIMITS } from "../src/entity-core-documents.ts";

const encoder = new TextEncoder();

function write16(view, offset, value) { view.setUint16(offset, value, true); }
function write32(view, offset, value) { view.setUint32(offset, value, true); }
function concatBytes(parts) {
  const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function makeZip(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path);
    const raw = encoder.encode(text);
    const compressed = deflateRawSync(raw);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    write32(lv, 0, 0x04034b50);
    write16(lv, 4, 20);
    write16(lv, 6, 0);
    write16(lv, 8, 8);
    write32(lv, 18, compressed.length);
    write32(lv, 22, raw.length);
    write16(lv, 26, name.length);
    local.set(name, 30);
    localParts.push(local, compressed);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    write32(cv, 0, 0x02014b50);
    write16(cv, 4, 20);
    write16(cv, 6, 20);
    write16(cv, 8, 0);
    write16(cv, 10, 8);
    write32(cv, 20, compressed.length);
    write32(cv, 24, raw.length);
    write16(cv, 28, name.length);
    write32(cv, 42, localOffset);
    central.set(name, 46);
    centralParts.push(central);
    localOffset += local.length + compressed.length;
  }

  const centralDirectory = concatBytes(centralParts);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  write32(ev, 0, 0x06054b50);
  write16(ev, 8, centralParts.length);
  write16(ev, 10, centralParts.length);
  write32(ev, 12, centralDirectory.length);
  write32(ev, 16, localOffset);
  return concatBytes([...localParts, centralDirectory, end]);
}

test("Entity Core extracts DOCX paragraphs locally and rejects XML entity declarations", async () => {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    "<w:p><w:r><w:t>Quarterly review</w:t></w:r></w:p>",
    "<w:p><w:r><w:t>Revenue &amp; operating costs</w:t></w:r></w:p>",
    "</w:body></w:document>",
  ].join("");
  const bytes = makeZip({ "word/document.xml": xml });
  const analysis = await analyzeEntityDocument({ name: "review.docx", size: bytes.length, bytes });
  assert.equal(analysis.kind, "word");
  assert.match(analysis.preview, /Quarterly review/);
  assert.match(analysis.preview, /Revenue & operating costs/);
  assert.match(analysis.warnings.join(" "), /images.*not included/i);

  const unsafe = makeZip({
    "word/document.xml": '<!DOCTYPE document [<!ENTITY x "expanded">]><w:document><w:p><w:t>&x;</w:t></w:p></w:document>',
  });
  await assert.rejects(() => analyzeEntityDocument({ name: "unsafe.docx", size: unsafe.length, bytes: unsafe }), /DTD or entity declaration/);
});

test("Entity Core profiles XLSX cached cell values without calculating formulas or executing macros", async () => {
  const workbook = '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Prices &amp; Volumes" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const relationships = '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  const sharedStrings = '<sst><si><t>Symbol</t></si><si><t>Price</t></si><si><t>ABC</t></si></sst>';
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><f>100+1</f><v>101</v></c></row></sheetData></worksheet>';
  const bytes = makeZip({
    "xl/workbook.xml": workbook,
    "xl/_rels/workbook.xml.rels": relationships,
    "xl/sharedStrings.xml": sharedStrings,
    "xl/worksheets/sheet1.xml": sheet,
  });
  const analysis = await analyzeEntityDocument({ name: "market-data.xlsx", size: bytes.length, bytes });
  assert.equal(analysis.kind, "spreadsheet");
  assert.equal(analysis.csvProfile?.rowCount, 1);
  assert.equal(analysis.csvProfile?.columnCount, 2);
  assert.match(analysis.preview, /Prices & Volumes/);
  assert.match(analysis.preview, /ABC/);
  assert.match(analysis.preview, /101/);
  assert.match(analysis.warnings.join(" "), /cached values only.*does not calculate/i);
  assert.match(analysis.warnings.join(" "), /number formats are preserved as raw cell values/i);
});

test("Office attachments have a bounded size and reject legacy or malformed archives", async () => {
  assert.equal(ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes, 5 * 1024 * 1024);
  const malformed = encoder.encode("not a ZIP archive");
  await assert.rejects(() => analyzeEntityDocument({ name: "broken.docx", size: malformed.length, bytes: malformed }), /valid ZIP-based/);
  const traversal = makeZip({ "../word/document.xml": "<w:document/>" });
  await assert.rejects(() => analyzeEntityDocument({ name: "traversal.docx", size: traversal.length, bytes: traversal }), /path traversal/);
  assert.throws(() => analyzeEntityDocument({ name: "legacy.doc", size: 1, bytes: new Uint8Array([0]) }), /modern/);
  assert.throws(() => analyzeEntityDocument({
    name: "too-large.xlsx",
    size: ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes + 1,
    bytes: new Uint8Array(ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes + 1),
  }), /5 MiB/);
});

test("Entity Core profiles bounded JSON Lines records without executing content", async () => {
  const text = [
    JSON.stringify({ symbol: "ABC", price: 101.5, currency: "INR" }),
    JSON.stringify({ symbol: "XYZ", price: 88, note: "second row" }),
    JSON.stringify({ symbol: "LMN", price: null, currency: "INR" }),
  ].join("\\n");
  const bytes = encoder.encode(text);
  const analysis = await analyzeEntityDocument({ name: "prices.jsonl", size: bytes.length, bytes });
  assert.equal(analysis.kind, "jsonl");
  assert.equal(analysis.jsonlProfile?.rowCount, 3);
  assert.equal(analysis.jsonlProfile?.profiledRowCount, 3);
  assert.equal(analysis.jsonlProfile?.columnCount, 4);
  assert.ok(analysis.jsonlProfile?.missingCellCount > 0);
  assert.match(analysis.preview, /Records read: 3/);
  assert.match(analysis.preview, /ABC/);
  assert.match(analysis.preview, /Nested objects and arrays.*no code.*executed/i);
  assert.equal(analysis.warnings.length, 0);
});

test("JSON Lines intake rejects malformed or non-object records", async () => {
  const malformed = encoder.encode('{"valid":true}\\n{"broken":');
  await assert.rejects(() => analyzeEntityDocument({ name: "broken.ndjson", size: malformed.length, bytes: malformed }), /record 2 is not valid JSON/);
  const scalar = encoder.encode('{"valid":true}\\n42');
  await assert.rejects(() => analyzeEntityDocument({ name: "scalar.jsonl", size: scalar.length, bytes: scalar }), /must be a JSON object/);
});

test("JSON Lines profiling caps rows, fields and cells and reports truncated profiling", async () => {
  const rows = Array.from({ length: ENTITY_DOCUMENT_LIMITS.maxJsonLinesRows + 3 }, (_, index) => ({
    id: index,
    value: "row-" + index,
  }));
  const text = rows.map((row) => JSON.stringify(row)).join("\\n");
  const bytes = encoder.encode(text);
  const analysis = await analyzeEntityDocument({ name: "large.ndjson", size: bytes.length, bytes });
  assert.equal(analysis.jsonlProfile?.rowCount, ENTITY_DOCUMENT_LIMITS.maxJsonLinesRows);
  assert.equal(analysis.jsonlProfile?.profiledRowCount, ENTITY_DOCUMENT_LIMITS.maxJsonLinesRows);
  assert.match(analysis.warnings.join(" "), /first 1,000 JSON Lines records/);
});
