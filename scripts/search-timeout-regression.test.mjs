import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("all user-facing research search forms use deadlines and abort stalled requests", async () => {
  const [freeWeb, markets, scholarly] = await Promise.all([
    read("src/free-web-research.tsx"),
    read("src/market-history-panel.tsx"),
    read("src/research-desk.tsx"),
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

  assert.match(scholarly, /runWithTimeout\(/);
  assert.match(scholarly, /timeoutMs:\s*30_000/);
  assert.match(scholarly, /onTimeout:\s*\(\)\s*=>\s*controller\.abort\(\)/);
});
