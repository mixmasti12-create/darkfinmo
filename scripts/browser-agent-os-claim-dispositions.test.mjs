import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Browser owner dispositions use a versioned local-only append store", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /claimDispositions: \{ keyPath: "dispositionId"/);
  assert.match(core, /name === "claimDispositions" && indexName === "requestId"/);
  const snapshotNames = core.slice(
    core.indexOf("const CLOUD_SNAPSHOT_STORE_NAMES"),
    core.indexOf("const CLOUD_SNAPSHOT_MAX_BYTES"),
  );
  assert.ok(snapshotNames.length > 0);
  assert.doesNotMatch(snapshotNames, /"claimDispositions"/,
    "local owner decisions must not be exported in browser cloud snapshots");
});

test("Browser owner disposition routes re-resolve the exact Risk-reviewed source claim", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /async listEvidenceClaimCandidates\(/);
  assert.match(core, /this\.listQuantSourceCandidates\(missionId, sourceTaskIdInput\)/);
  assert.match(core, /sourceToolOutput\.retrievalMode !== "user_supplied_local_import"/);
  assert.match(core, /sourceFactHash/);
  assert.match(core, /reviewerInvocationId/);
  assert.match(core, /route === "\/evidence\/claim-candidates"/);
  assert.match(core, /route === "\/evidence\/claim-dispositions"/);
  assert.match(core, /async recordEvidenceClaimDisposition\(/);
  assert.match(core, /store\.add\(record\)/);
  assert.doesNotMatch(core.slice(core.indexOf("async recordEvidenceClaimDisposition"), core.indexOf("async listModels")),
    /\.put\(record\)|\.delete\(/,
    "owner history must be append-only through the runtime API");
  assert.match(core, /claimTruthStatus: "not_assessed"/);
  assert.match(core, /sourceIndependenceStatus: "not_assessed"/);
  assert.match(core, /automatedVerification: "not_performed"/);
  assert.match(core, /quantitativeApproval: "not_approved"/);
  assert.match(core, /reviewAuthority: "browser_local_owner_action"/);
});

test("Browser six-role acceptance exercises owner disposition replay, stale-write rejection and revision history", async () => {
  const qa = await read(".qa/agent-os-six-role-browser.mjs");
  assert.match(qa, /\/evidence\/claim-candidates/);
  assert.match(qa, /browser-owner-acceptance-0001/);
  assert.match(qa, /staleDecisionRejected/);
  assert.match(qa, /supersedesDispositionId/);
  assert.match(qa, /ownerDispositionCount, 2/);
});
