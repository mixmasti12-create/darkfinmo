const nowMs = Date.now();
const endDate = new Date(nowMs).toISOString().slice(0, 10);
const startDate = new Date(nowMs - 730 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const endpoint = "https://getmarkethistory.com/api/v1/bars/stocks/us/AAPL/1d?start=" + startDate + "&end=" + endDate;
const maximumAgeDays = 7;
const maximumBytes = 500_000;

function stop(message) {
  process.stderr.write("Market History live probe failed: " + message + "\n");
  process.exitCode = 1;
}

function parseRows(body) {
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    try {
      payload = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line));
    } catch {
      throw new Error("response was neither JSON nor NDJSON");
    }
  }
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    for (const key of ["bars", "data", "results", "rows", "items"]) {
      if (Array.isArray(payload[key])) return payload[key];
    }
    if (payload.timestamp || payload.time) return [payload];
  }
  throw new Error("response did not contain a bar array");
}

try {
  const response = await fetch(endpoint, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error("provider HTTP " + response.status);
  const body = await response.text();
  if (Buffer.byteLength(body, "utf8") > maximumBytes) throw new Error("sample exceeded the safe response-size bound");
  const rows = parseRows(body);
  if (rows.length < 2 || rows.length > 600) throw new Error("sample row count was outside the safe 2–600 range");

  const bars = rows.map((row) => {
    if (!row || typeof row !== "object") throw new Error("sample contained a malformed bar");
    if (row.symbol !== undefined && String(row.symbol).toUpperCase() !== "AAPL") {
      throw new Error("provider returned a ticker other than AAPL");
    }
    if (row.is_gap === true || (Number(row.gap_fill_method) || 0) !== 0) {
      throw new Error("provider returned a synthetic gap-filled bar");
    }
    const rawTimestamp = row.timestamp ?? row.time ?? row.datetime ?? row.date;
    if (typeof rawTimestamp !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(rawTimestamp)) {
      throw new Error("sample timestamp was not an RFC 3339 timestamp with an explicit timezone");
    }
    const timestamp = Date.parse(rawTimestamp);
    const open = Number(row.open);
    const high = Number(row.high);
    const low = Number(row.low);
    const close = Number(row.close);
    if (!Number.isFinite(timestamp) || ![open, high, low, close].every((v) => Number.isFinite(v) && v > 0)) {
      throw new Error("sample contained an invalid timestamp or OHLC value");
    }
    if (low > Math.min(open, close) || high < Math.max(open, close) || high < low) {
      throw new Error("sample contained inconsistent OHLC values");
    }
    if (row.volume !== undefined && (!Number.isFinite(Number(row.volume)) || Number(row.volume) < 0)) {
      throw new Error("sample contained an invalid volume value");
    }
    return { timestamp };
  }).sort((a, b) => a.timestamp - b.timestamp);

  const unique = bars.filter((bar, index) => index === 0 || bars[index - 1].timestamp !== bar.timestamp);
  if (unique.length !== bars.length) throw new Error("sample contained duplicate daily bar timestamps");
  if (unique.length < 2) throw new Error("sample did not contain two distinct daily observations");
  const now = nowMs;
  const newest = unique.at(-1).timestamp;
  const ageHours = (now - newest) / 3_600_000;
  if (ageHours < 0) {
    throw new Error("provider returned a future-dated daily bar");
  }
  if (ageHours > maximumAgeDays * 24) {
    throw new Error("newest sample bar is older than the seven-day stale threshold");
  }

  process.stdout.write(
    "PASS: GetMarketHistory keyless two-year stocks/us daily endpoint; " +
    unique.length + " observations; newest bar age " + ageHours.toFixed(1) +
    " hours; actual publication age reported; no fixed delay assumed; no raw prices printed.\n"
  );
} catch (error) {
  stop(error instanceof Error ? error.message : "unknown provider probe failure");
}
