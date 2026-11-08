export function escapeCsvCell(value) {
  const isFiniteNumber = typeof value === "number" && Number.isFinite(value);
  let text = value === null || value === undefined ? "" : String(value);
  const formulaLeading = /^[\s]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/u.test(text);
  if (!isFiniteNumber && formulaLeading) text = "\t" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function toCsv(rows) {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
}
