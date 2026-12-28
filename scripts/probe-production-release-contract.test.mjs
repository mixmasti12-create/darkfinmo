import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const probeUrl = new URL("./probe-production-release.mjs", import.meta.url);
const workflowUrl = new URL("../.github/workflows/probe-production-release.yml", import.meta.url);
const probe = await readFile(probeUrl, "utf8");
const workflow = await readFile(workflowUrl, "utf8");

test("production release verification remains manual-only to avoid checks-pass deploy deadlocks", () => {
  const triggerBlock = workflow.match(/^on:\s*\n([\s\S]*?)(?=^permissions:)/m)?.[1] ?? "";
  assert.match(triggerBlock, /^\s+workflow_dispatch:\s*$/m);
  assert.doesNotMatch(triggerBlock, /^\s+(?:push|pull_request|schedule):/m);
});

test("manual production verification checks out and verifies the exact selected main commit", () => {
  assert.match(workflow, /ref:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(workflow, /DARKFINMO_EXPECTED_RENDER_BRANCH:\s*\$\{\{\s*github\.ref_name\s*\}\}/);
  assert.match(workflow, /DARKFINMO_EXPECTED_RENDER_COMMIT:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(probe, /assert\.equal\(expectedBranch,\s*"main"/);
  assert.match(probe, /release\?\.branch === expectedBranch/);
  assert.match(probe, /release\?\.runtimeBranch === expectedBranch/);
  assert.match(probe, /release\?\.buildCommit === release\.commit/);
  assert.match(probe, /release\?\.runtimeCommit === release\.commit/);
  assert.match(probe, /release\?\.runtimeMatchesBuild === true/);
  assert.match(probe, /Date\.now\(\) \+ 180_000/);
});

test("production release verification uses read-only GET requests", () => {
  assert.match(probe, /return fetch\(baseUrl \+ path,/);
  assert.doesNotMatch(probe, /\bmethod:\s*["'](?:POST|PUT|PATCH|DELETE)["']/i);
  assert.doesNotMatch(probe, /\bbody:\s*/i);
});

test("production release verification exercises free public search and validates evidence timestamps", () => {
  assert.match(probe, /\/api\/v1\/research\/search\/status/);
  assert.match(probe, /\/api\/v1\/research\/search\?q=Reserve%20Bank%20of%20India/);
  assert.match(probe, /publicResearch\.value\.status,\s*"ok"/);
  assert.match(probe, /publicResearch\.value\.results\.length > 0/);
  assert.match(probe, /Date\.parse\(publicResearch\.value\.retrievedAt\)/);
  assert.match(probe, /result\.retrievedAt,\s*publicResearch\.value\.retrievedAt/);
});

test("production release verification does not pin retired Render or Neon infrastructure identifiers", () => {
  assert.doesNotMatch(probe, /deploy\/github-main-snapshot-2026-11-11/);
  assert.doesNotMatch(probe, /a88c80cd77dab4ea01ce4c58b7016c8660eae8d7/);
  assert.doesNotMatch(probe, /ep-cold-haze-biolua19/);
  assert.match(probe, /authProjectIds/);
  assert.match(probe, /authProjectIds\.has\(url\.hostname\.split\("\."\)\[0\]\)/);
});
