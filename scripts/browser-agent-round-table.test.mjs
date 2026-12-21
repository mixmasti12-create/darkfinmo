import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Round Table performs exactly two browser-local specialist rounds, one Quant revision and one Commander decision", async () => {
  const [runtime, core, kernel] = await Promise.all([
    read("src/browser-agent-os/round-table-runtime.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/browser-model-kernel.ts"),
  ]);
  for (const agent of ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]) {
    assert.ok(runtime.includes('"' + agent + '"'), "Missing Round Table reviewer " + agent);
  }
  assert.match(runtime, /Round 1/);
  assert.match(runtime, /Round 2/);
  assert.match(runtime, /Quant Strategist · one bounded revision/);
  assert.match(runtime, /Commander · final staging decision/);
  assert.match(runtime, /revisionRaw = await modelJson/);
  assert.ok(runtime.includes("}, 250)"));
  assert.ok(core.includes("const round1 = validateReviews(input.round1, 1);"));
  assert.ok(core.includes("const round2 = validateReviews(input.round2, 2);"));
  assert.match(core, /twoRoundsComplete/);
  assert.match(core, /noHighOrCriticalRiskAuditorVeto/);
  assert.match(core, /Only Risk Auditor may create Round Table veto flags/);
  assert.match(runtime, /UX Intelligence/);
  assert.match(runtime, /publication versus event chronology/);
  assert.doesNotMatch(core, /UX objections must quote an exact excerpt/);
  assert.doesNotMatch(runtime, /UX Intelligence must quote an exact phrase/);
  assert.doesNotMatch(runtime, /evidenceSupported:[^,]+\|\|\s*agentId === "ux-intelligence"/);
  assert.match(runtime, /evidenceSupported: evidenceFactIds\.length > 0 \|\| calculationIds\.length > 0/);
  assert.match(core, /approvalScope: finalStatus === "approved_for_staging" \? "staging_only"/);
  assert.doesNotMatch(runtime + core, /setInterval|setTimeout|new Worker|CreateWebWorkerMLCEngine|fetch\s*\(/);
  assert.match(kernel, /response_format: \{ type: "json_object" \}/);
  assert.match(runtime, /revalidateQueuedBrowserAgentRoleInference/);
  assert.equal((runtime.match(/modelJson\(api, kernel, state\.modelId,/g) ?? []).length, 4,
    "both review rounds, Quant revision and Commander closeout must reauthorize at queue time");
});

test("Round Table cannot approve stale evidence, invalid calculations or a prior critical veto", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /evidenceFresh/);
  assert.match(core, /calculationHashesMatch/);
  assert.match(core, /independentCalculationsPass/);
  assert.match(core, /noExistingCriticalMissionVeto/);
  assert.match(core, /existingCriticalVeto/);
  assert.match(core, /needs_human_review/);
});
