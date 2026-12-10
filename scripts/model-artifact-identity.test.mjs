import test from "node:test";
import assert from "node:assert/strict";
import { rejectUnverifiedModelDigest } from "../src/browser-agent-os/model-artifact-identity.mjs";

test("unavailable artifact attestation leaves the model digest null", () => {
  assert.equal(rejectUnverifiedModelDigest(undefined), null);
  assert.equal(rejectUnverifiedModelDigest(null), null);
});

test("caller-supplied model digests are rejected regardless of shape", () => {
  for (const value of [
    "sha256:" + "a".repeat(64),
    "sha256:" + "b".repeat(64),
    "model-name-derived",
    "",
    7,
    {},
  ]) {
    assert.throws(
      () => rejectUnverifiedModelDigest(value),
      /caller-supplied model digest.*trusted loader/i,
    );
  }
});
