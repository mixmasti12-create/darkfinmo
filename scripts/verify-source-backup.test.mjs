import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { extractSourceEntries, inspectSourceArchive, verifySourceChecksum } from "./verify-source-backup.mjs";

function octal(value, width) {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

function tarEntry(path, content = "", type = "0", linkName = "") {
  const data = Buffer.from(content);
  const header = Buffer.alloc(512);
  Buffer.from(path).copy(header, 0, 0, 100);
  Buffer.from(octal(0o644, 8), "ascii").copy(header, 100);
  Buffer.from(octal(0, 8), "ascii").copy(header, 108);
  Buffer.from(octal(0, 8), "ascii").copy(header, 116);
  Buffer.from(octal(type === "5" ? 0 : data.length, 12), "ascii").copy(header, 124);
  Buffer.from(octal(0, 12), "ascii").copy(header, 136);
  header.fill(32, 148, 156);
  header[156] = type.charCodeAt(0);
  Buffer.from(linkName).copy(header, 157, 0, 100);
  Buffer.from("ustar\0").copy(header, 257);
  Buffer.from("00").copy(header, 263);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  Buffer.from(checksum.toString(8).padStart(6, "0") + "\0 ", "ascii").copy(header, 148);
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
  return type === "5" ? [header] : [header, data, padding];
}

function createArchive(overrides = []) {
  const files = [
    tarEntry("./", "", "5"),
    tarEntry("./package.json", JSON.stringify({ name: "darkfinmo-test", scripts: { test: "node --test" } })),
    tarEntry("./server.mjs", "export {};"),
    tarEntry("./server.test.mjs", "import 'node:test';"),
    tarEntry("./index.html", "<!doctype html>"),
    tarEntry("./smoke-test.mjs", "console.log('ok');")
  ];
  const tar = Buffer.concat([...files.flat(), ...overrides.flat(), Buffer.alloc(1024)]);
  return gzipSync(tar);
}

function sidecarFor(bytes, filename = "darkfinmo-source-backup-2026-10-17.tar.gz") {
  return createHash("sha256").update(bytes).digest("hex") + "  " + filename + "\n";
}

test("inspects a valid source archive and finds its application root", () => {
  const archive = createArchive();
  const inspected = inspectSourceArchive(archive);
  assert.equal(inspected.appRoot, "");
  assert.equal(inspected.fileCount, 5);
  assert.ok(inspected.uncompressedBytes > 0);
});

test("supports the legacy nested darkfinmo-web source layout", () => {
  const entries = [
    tarEntry("darkfinmo-web/", "", "5"),
    tarEntry("darkfinmo-web/package.json", JSON.stringify({ scripts: { test: "node --test" } })),
    tarEntry("darkfinmo-web/server.mjs", "export {};"),
    tarEntry("darkfinmo-web/server.test.mjs", "import 'node:test';"),
    tarEntry("darkfinmo-web/index.html", "<!doctype html>"),
    tarEntry("darkfinmo-web/smoke-test.mjs", "console.log('ok');")
  ];
  const inspected = inspectSourceArchive(gzipSync(Buffer.concat([...entries.flat(), Buffer.alloc(1024)])));
  assert.equal(inspected.appRoot, "darkfinmo-web");
});

test("verifies the exact sha256sum-compatible checksum sidecar format", () => {
  const archive = createArchive();
  const result = verifySourceChecksum(archive, sidecarFor(archive), "darkfinmo-source-backup-2026-10-17.tar.gz");
  assert.equal(result.bytes, archive.length);
  assert.equal(result.fileName, "darkfinmo-source-backup-2026-10-17.tar.gz");
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
});

test("rejects a corrupted archive checksum", () => {
  const archive = createArchive();
  const sidecar = "0".repeat(64) + "  darkfinmo-source-backup-2026-10-17.tar.gz\n";
  assert.throws(() => verifySourceChecksum(archive, sidecar, "darkfinmo-source-backup-2026-10-17.tar.gz"), /checksum mismatch/i);
});

test("rejects a checksum sidecar for a different filename", () => {
  const archive = createArchive();
  assert.throws(() => verifySourceChecksum(archive, sidecarFor(archive, "other.tar.gz"), "darkfinmo-source-backup-2026-10-17.tar.gz"), /filename does not match/i);
});

test("rejects malformed checksum sidecars without a trailing newline", () => {
  const archive = createArchive();
  assert.throws(() => verifySourceChecksum(archive, sidecarFor(archive).trimEnd(), "darkfinmo-source-backup-2026-10-17.tar.gz"), /trailing newline/i);
});

test("rejects a TAR header with an invalid checksum", () => {
  const archive = createArchive();
  const tar = gunzipSync(archive);
  tar[0] = tar[0] ^ 1;
  assert.throws(() => inspectSourceArchive(gzipSync(tar)), /header checksum mismatch/i);
});

test("rejects path traversal before extraction", () => {
  const archive = createArchive([tarEntry("../outside.txt", "bad")]);
  assert.throws(() => inspectSourceArchive(archive), /unsafe archive path/i);
});

test("rejects source archives containing environment files or dependencies", () => {
  for (const path of ["./.env.production", "./node_modules/pkg/index.js", "./.git/config"]) {
    assert.throws(() => inspectSourceArchive(createArchive([tarEntry(path, "private") ])), /unexpectedly contains/i);
  }
});

test("rejects symbolic links and other non-regular TAR entries", () => {
  const archive = createArchive([tarEntry("./linked-file", "", "2", "../../outside")]);
  assert.throws(() => inspectSourceArchive(archive), /unsupported TAR entry type/i);
});

test("rejects archives that omit required application files", () => {
  const files = [
    tarEntry("./package.json", JSON.stringify({ scripts: { test: "node --test" } })),
    tarEntry("./server.mjs", "export {};"),
    tarEntry("./server.test.mjs", "import 'node:test';"),
    tarEntry("./index.html", "<!doctype html>")
  ];
  assert.throws(() => inspectSourceArchive(gzipSync(Buffer.concat([...files.flat(), Buffer.alloc(1024)]))), /exactly one application root/i);
});

test("refuses npm pretest/posttest hooks in a recovered package", () => {
  const files = [
    tarEntry("./", "", "5"),
    tarEntry("./package.json", JSON.stringify({ scripts: { test: "node --test", pretest: "touch unsafe" } })),
    tarEntry("./server.mjs", "export {};"),
    tarEntry("./server.test.mjs", "import 'node:test';"),
    tarEntry("./index.html", "<!doctype html>"),
    tarEntry("./smoke-test.mjs", "console.log('ok');")
  ];
  const archive = gzipSync(Buffer.concat([...files.flat(), Buffer.alloc(1024)]));
  assert.throws(() => inspectSourceArchive(archive), /pretest.*posttest/i);
});
test("extracts verified regular files only within the supplied restore directory", () => {
  const inspected = inspectSourceArchive(createArchive());
  const destination = mkdtempSync(join(tmpdir(), "darkfinmo-verify-test-"));
  try {
    extractSourceEntries(inspected.entries, destination);
    assert.equal(readFileSync(join(destination, "server.mjs"), "utf8"), "export {};");
    assert.equal(readFileSync(join(destination, "package.json"), "utf8"), JSON.stringify({ name: "darkfinmo-test", scripts: { test: "node --test" } }));
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});
