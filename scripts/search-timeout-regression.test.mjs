import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("all user-facing research search forms use deadlines and abort stalled requests", async () => {
  const [freeWeb, markets, scholarly, social, stockPicker, entityChat, diagnostics, entityTools, pageRetrieval] = await Promise.all([
    read("src/free-web-research.tsx"),
    read("src/market-history-panel.tsx"),
    read("src/research-desk.tsx"),
    read("src/social-research.tsx"),
    read("src/stock-picker.tsx"),
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-diagnostics.tsx"),
    read("src/autonomous-entity-console.tsx"),
    read("src/entity-core-public-page-retrieval.mjs"),
  ]);
  assert.match(freeWeb, /runWithTimeout\(/);
  assert.match(freeWeb, /timeoutMs:\s*25_000/);
  assert.match(freeWeb, /timeoutMs:\s*30_000/);
  assert.match(freeWeb, /onTimeout:\s*\(\)\s*=>\s*controller\.abort\(\)/);

  assert.match(markets, /runWithTimeout\(/);
  assert.match(markets, /timeoutMs:\s*45_000/);
  assert.match(markets, /researchRequestRef\.current\?\.abort\(\)/);
  assert.match(markets, /onTimeout:\s*\(\)\s*=>\s*controller\.abort\(\)/);
  assert.match(markets, /if \(researchRequestRef\.current === controller\)/);
  assert.match(markets, /if \(researchRequestRef\.current !== controller \|\| controller\.signal\.aborted\) return/);

  assert.match(scholarly, /runWithTimeout\(/);
  assert.match(scholarly, /timeoutMs:\s*30_000/);
  assert.match(scholarly, /onTimeout:\s*\(\)\s*=>\s*controller\.abort\(\)/);

  assert.match(social, /runWithTimeout\(/);
  assert.match(social, /timeoutMs:\s*35_000/);
  assert.match(social, /activeSearchRef\.current\?\.abort\(\)/);
  assert.match(social, /timeoutMs:\s*12_000/);

  assert.match(stockPicker, /runWithTimeout\(/);
  assert.match(stockPicker, /timeoutMs:\s*20_000/);
  assert.match(stockPicker, /if \(active\) setCatalogLoading\(false\)/);

  assert.match(entityChat, /timeoutMs:\s*15_000/);
  assert.match(entityChat, /timeoutMs:\s*25_000/);
  assert.match(entityChat, /timeoutMs:\s*45_000/);
  assert.equal((entityChat.match(/runWithTimeout\(/g) ?? []).length, 4);
  assert.match(diagnostics, /runWithTimeout\(/);
  assert.match(diagnostics, /timeoutMs:12_000/);
  assert.match(diagnostics, /timeoutMs:45_000/);

  assert.match(entityTools, /timeoutMs:\s*15_000/);
  assert.match(entityTools, /timeoutMs:\s*20_000/);
  assert.match(entityTools, /activeController\?\.abort\(\)/);
});
