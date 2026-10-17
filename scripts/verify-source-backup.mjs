import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REQUIRED_FILES = ["package.json", "server.mjs", "server.test.mjs", "index.html", "smoke-test.mjs"];

function fail(message) {
  throw new Error(message);
}

function readNullTerminated(buffer, start, end) {
  const slice = buffer.subarray(start, end);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul < 0 ? slice.length : nul).toString("utf8");
}

function parseOctal(buffer, label) {
  const text = buffer.toString("ascii").replace(/\0.*$/s, "").trim();
  if (!text) return 0;
  if (!/^[0-7]+$/.test(text)) fail("Invalid TAR octal field: " + label);
  const value = Number.parseInt(text, 8);
  if (!Number.isSafeInteger(value) || value < 0) fail("Unsafe TAR numeric field: " + label);
  return value;
}

function normalizeArchivePath(rawPath, type) {
  if (typeof rawPath !== "string" || !rawPath || /[\0\r\n]/.test(rawPath)) fail("Archive contains an empty or malformed path.");
  let path = rawPath;
  while (path.startsWith("./")) path = path.slice(2);
  path = path.replace(/\/+$/, "");
  if (path === "" || path === ".") {
    if (type !== "5") fail("Archive contains a file with an empty path.");
    return "";
  }
  if (path.startsWith("/") || path.includes("\\") || /^[A-Za-z]:/.test(path)) fail("Unsafe absolute archive path: " + rawPath);
  const parts = path.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) fail("Unsafe archive path component: " + rawPath);
  if (parts.some(part => part === ".git" || part === "node_modules" || part === ".env" || part.startsWith(".env."))) {
    fail("Archive unexpectedly contains Git internals, dependencies, or an environment file: " + rawPath);
  }
  return parts.join("/");
}

function findApplicationRoot(entries) {
  const files = new Map(entries.filter(entry => !entry.directory).map(entry => [entry.path, entry]));
  const roots = [];
  for (const entry of entries) {
    if (entry.directory || entry.path !== "package.json" && !entry.path.endsWith("/package.json")) continue;
    const root = entry.path === "package.json" ? "" : entry.path.slice(0, -"/package.json".length);
    if (REQUIRED_FILES.every(name => files.has(root ? root + "/" + name : name))) roots.push(root);
  }
  if (roots.length !== 1) fail("Archive must contain exactly one application root with the required source and test files.");
  const root = roots[0];
  const packagePath = root ? root + "/package.json" : "package.json";
  let packageJson;
  try {
    packageJson = JSON.parse(files.get(packagePath).data.toString("utf8"));
  } catch {
    fail("Recovered package.json is invalid JSON.");
  }
  if (!packageJson || !packageJson.scripts || typeof packageJson.scripts.test !== "string" || !packageJson.scripts.test.trim()) {
    fail("Recovered package.json does not define a test command.");
  }
  if (packageJson.scripts.pretest || packageJson.scripts.posttest) {
    fail("Refusing to run npm test because the archive defines pretest/posttest lifecycle scripts.");
  }
  return root;
}

export function inspectSourceArchive(gzipBytes) {
  const bytes = Buffer.isBuffer(gzipBytes) ? gzipBytes : Buffer.from(gzipBytes);
  if (bytes.length < 20 || bytes.length > MAX_ARCHIVE_BYTES) fail("Compressed archive size is outside the permitted bounds.");
  let tar;
  try {
    tar = gunzipSync(bytes, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } catch {
    fail("Archive is not a valid bounded gzip stream.");
  }
  const entries = [];
  const seen = new Set();
  let offset = 0;
  let foundEnd = false;
  let totalFileBytes = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) {
      foundEnd = true;
      if (!tar.subarray(offset).every(byte => byte === 0)) fail("TAR archive contains non-zero data after its end marker.");
      break;
    }

    const storedChecksum = parseOctal(header.subarray(148, 156), "checksum");
    let calculatedChecksum = 0;
    for (let i = 0; i < 512; i++) calculatedChecksum += i >= 148 && i < 156 ? 32 : header[i];
    if (storedChecksum !== calculatedChecksum) fail("TAR header checksum mismatch.");

    const name = readNullTerminated(header, 0, 100);
    const prefix = readNullTerminated(header, 345, 500);
    const rawPath = prefix ? prefix + "/" + name : name;
    const typeByte = header[156];
    const type = typeByte === 0 ? "0" : String.fromCharCode(typeByte);
    if (type !== "0" && type !== "5") fail("Archive contains a link, extension header, or unsupported TAR entry type.");
    const path = normalizeArchivePath(rawPath, type);
    if (seen.has(path)) fail("Archive contains a duplicate path: " + rawPath);
    seen.add(path);

    const size = parseOctal(header.subarray(124, 136), "size");
    if (type === "5" && size !== 0) fail("Archive directory entry has unexpected content.");
    if (size > MAX_FILE_BYTES) fail("Archive contains a file larger than the permitted limit.");
    totalFileBytes += size;
    if (totalFileBytes > MAX_UNCOMPRESSED_BYTES) fail("Archive expands beyond the permitted content limit.");
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) fail("TAR entry content is truncated.");
    const data = type === "5" ? Buffer.alloc(0) : Buffer.from(tar.subarray(dataStart, dataEnd));
    entries.push({ path, directory: type === "5", size, data });
    offset = dataStart + Math.ceil(size / 512) * 512;
    if (offset > tar.length) fail("TAR padding extends beyond the archive.");
  }

  if (!foundEnd || entries.length === 0) fail("TAR archive is missing its end marker or source entries.");
  const appRoot = findApplicationRoot(entries);
  return { entries, appRoot, uncompressedBytes: tar.length, fileCount: entries.filter(entry => !entry.directory).length };
}

export function verifySourceChecksum(archiveBytes, sidecarText, archiveName) {
  if (!Buffer.isBuffer(archiveBytes)) archiveBytes = Buffer.from(archiveBytes);
  if (typeof sidecarText !== "string") fail("Checksum sidecar must be UTF-8 text.");
  const match = /^([a-f0-9]{64})  ([^\r\n]+)\r?\n$/i.exec(sidecarText);
  if (!match) fail("Checksum sidecar must contain a SHA-256 digest, two spaces, a filename, and a trailing newline.");
  if (match[2] !== basename(archiveName)) fail("Checksum sidecar filename does not match the selected archive.");
  const actual = createHash("sha256").update(archiveBytes).digest("hex");
  const expected = match[1].toLowerCase();
  if (actual !== expected) fail("SHA-256 checksum mismatch; the archive may be incomplete or corrupted.");
  return { sha256: actual, fileName: match[2], bytes: archiveBytes.length };
}

export function extractSourceEntries(entries, destination) {
  const root = resolve(destination);
  mkdirSync(root, { recursive: true });
  for (const entry of entries) {
    if (!entry.path) continue;
    const target = resolve(root, ...entry.path.split("/"));
    const rel = relative(root, target);
    if (rel === ".." || rel.startsWith(".." + sep) || resolve(target) === root) fail("Refusing to extract outside the restore directory.");
    if (entry.directory) {
      mkdirSync(target, { recursive: true, mode: 0o755 });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true, mode: 0o755 });
    writeFileSync(target, entry.data, { flag: "wx", mode: 0o644 });
  }
}

function main() {
  const archiveArg = process.argv[2];
  if (!archiveArg) {
    console.error("Usage: node scripts/verify-source-backup.mjs <archive.tar.gz> [archive.tar.gz.sha256]");
    process.exitCode = 2;
    return;
  }
  const archivePath = resolve(archiveArg);
  const sidecarPath = resolve(process.argv[3] || archivePath + ".sha256");
  let temporaryDirectory;
  try {
    const archiveBytes = readFileSync(archivePath);
    const checksumText = readFileSync(sidecarPath, "utf8");
    const checksum = verifySourceChecksum(archiveBytes, checksumText, archivePath);
    const inspected = inspectSourceArchive(archiveBytes);
    temporaryDirectory = mkdtempSync(join(tmpdir(), "darkfinmo-restore-check-"));
    extractSourceEntries(inspected.entries, temporaryDirectory);
    const appDirectory = inspected.appRoot ? join(temporaryDirectory, ...inspected.appRoot.split("/")) : temporaryDirectory;

    console.log("Checksum verified: " + checksum.sha256);
    console.log("Archive validated: " + inspected.fileCount + " files, " + inspected.uncompressedBytes + " uncompressed bytes.");
    console.log("Running the recovered application's npm test command in a temporary directory…");
    const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["test"], {
      cwd: appDirectory,
      stdio: "inherit",
      timeout: 120000,
      windowsHide: true,
      shell: process.platform === "win32"
    });
    if (result.error) fail("Could not run the recovered test command: " + result.error.message);
    if (result.status !== 0) fail("Recovered source tests did not pass (exit code " + result.status + ").");
    console.log("RESTORE VERIFICATION PASSED. Temporary extracted files will now be removed.");
  } catch (error) {
    console.error("RESTORE VERIFICATION FAILED: " + (error?.message || "Unknown recovery error"));
    process.exitCode = 1;
  } finally {
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
