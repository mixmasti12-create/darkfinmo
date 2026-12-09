import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Mission Control exposes browser-local owner review with exact Risk-reviewed source lineage", async () => {
  const ui = await read("src/mission-control.tsx");
  assert.match(ui, /\/evidence\/claim-candidates\?missionId=/);
  assert.match(ui, /\/evidence\/claim-dispositions\?missionId=/);
  assert.match(ui, /reviewerInvocationId/);
  assert.match(ui, /sourceFactHash/);
  assert.match(ui, /browser_local_owner_action|local browser owner disposition/i);
  assert.match(ui, /Claim truth: not assessed/);
  assert.match(ui, /Independence: not assessed/);
  assert.match(ui, /quantitative approval was not granted/);
});

test("Mission Control owner decisions are append-only, revision-bound and rationale-gated", async () => {
  const ui = await read("src/mission-control.tsx");
  assert.match(ui, /expectedPreviousDispositionId: latest\?\.dispositionId \?\? null/);
  assert.match(ui, /requestId = "browser-owner-" \+ crypto\.randomUUID\(\)/);
  assert.match(ui, /rationale\.length < 20/);
  assert.match(ui, /Record owner disposition/);
  assert.match(ui, /A later change creates a new revision and cannot overwrite this record/);
});

test("Mission Control makes local-browser authority distinct from account authentication", async () => {
  const ui = await read("src/mission-control.tsx");
  assert.match(ui, /Local browser-profile action/);
  assert.match(ui, /not as an account-authenticated decision/);
  assert.match(ui, /Claim truth and source independence remain not assessed/);
});
