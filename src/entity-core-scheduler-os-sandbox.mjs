/**
 * Linux-only, single-invocation S3 OS sandbox executor.
 *
 * A trusted, pre-bundled capability module runs in Bubblewrap mount/PID/
 * network/user namespaces, under Node's permission model and inherited
 * rlimits. Only one curated module directory, the Node executable directory,
 * and the Node runtime library directories are mounted read-only. The
 * workspace is an ephemeral size-limited tmpfs.
 *
 * This is a bounded isolation primitive, not a VM or proof against kernel
 * exploits. It deliberately has no in-process fallback and is not registered
 * as a production worker. A caller must supply an owner-scoped, idempotent
 * deliverable writer; only redacted output leaves the sandbox.
 */
import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  accessSync,
  constants as fsConstants,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";

export const ENTITY_CORE_SCHEDULER_OS_SANDBOX_SCHEMA =
  "entity-core.scheduler-os-sandbox.v1";

export const ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS = Object.freeze({
  maxWallTimeMs: 300_000,
  maxInputBytes: 4_000_000,
  maxOutputBytes: 1_000_000,
  maxWorkspaceBytes: 64 * 1024 * 1024,
  maxHeapMb: 256,
  maxOpenFiles: 64,
  maxStderrBytes: 16_384,
  maxMemoryMb: 256,
  maxProcesses: 32,
  cpuQuotaPercent: 100,
});

const SECRET_KEY = /(?:password|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key|access[_-]?key)/i;
const TOKEN_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16})\b/g,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*[^\s,;]+/gi,
];
const MAX_SANDBOX_ARTIFACT_COUNT = 10;
const MAX_SANDBOX_ARTIFACT_BYTES = 128 * 1024;
const MAX_SANDBOX_ARTIFACT_TOTAL_BYTES = 512 * 1024;
const SANDBOX_ARTIFACT_TYPES = Object.freeze({
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
});

export class EntityCoreSchedulerOsSandboxError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerOsSandboxError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreSchedulerOsSandboxError(code, message);
}

const SECCOMP_POLICIES = Object.freeze({
  x64: Object.freeze({
    auditArch: 0xc000003e,
    clone: 56,
    fork: Object.freeze([57, 58]),
    clone3: 435,
    ptrace: 101,
    unshare: 272,
    denied: Object.freeze([
      155, 161, 163, 164, 165, 166, 167, 168, 169, 172, 173, 175, 176,
      227, 246, 248, 249, 250, 298, 304, 305, 308, 310, 311, 313, 317,
      320, 321, 323, 425, 426, 427, 428, 429, 430, 431, 432, 433, 442,
    ]),
  }),
  arm64: Object.freeze({
    auditArch: 0xc00000b7,
    clone: 220,
    fork: Object.freeze([]),
    clone3: 435,
    ptrace: 117,
    unshare: 97,
    denied: Object.freeze([
      39, 40, 41, 51, 89, 104, 105, 106, 112, 142, 170, 217, 218, 219,
      224, 225, 241, 265, 266, 268, 270, 271, 273, 277, 280, 282, 425, 426,
      427, 428, 429, 430, 431, 432, 433, 442,
    ]),
  }),
});

const SECCOMP_RET_KILL_PROCESS = 0x80000000;
const SECCOMP_RET_ERRNO = 0x00050000;
const SECCOMP_RET_ALLOW = 0x7fff0000;
const EPERM = 1;
const ENOSYS = 38;
const CLONE_THREAD = 0x00010000;
const CLONE_NEW_NAMESPACE_MASK = 0x7e020080;

/**
 * Build an architecture-checked seccomp cBPF denylist for the Linux sandbox.
 * It blocks process creation other than threads and blocks namespace changes
 * and high-risk kernel interfaces. This is a hardening denylist, not a full
 * syscall allowlist; Bubblewrap passes the compiled program to the sandbox.
 */
export function createEntityCoreSchedulerOsSeccompProgram(architecture = process.arch) {
  const policy = SECCOMP_POLICIES[architecture];
  if (!policy) fail("sandbox_unavailable", "The seccomp syscall policy does not support this Linux architecture.");
  const instructions = [];
  const emit = (code, jt = 0, jf = 0, k = 0) => {
    instructions.push({ code, jt, jf, k: k >>> 0 });
  };
  const deny = (syscallNumber, errno = EPERM) => {
    emit(0x15, 0, 1, syscallNumber);
    emit(0x06, 0, 0, SECCOMP_RET_ERRNO | errno);
  };

  // Load and validate seccomp_data.arch before interpreting syscall numbers.
  emit(0x20, 0, 0, 4);
  emit(0x15, 1, 0, policy.auditArch);
  emit(0x06, 0, 0, SECCOMP_RET_KILL_PROCESS);
  emit(0x20, 0, 0, 0);
  if (architecture === "x64") {
    // x32 uses AUDIT_ARCH_X86_64 but sets __X32_SYSCALL_BIT in nr.
    emit(0x45, 0, 1, 0x40000000);
    emit(0x06, 0, 0, SECCOMP_RET_ERRNO | EPERM);
  }

  // Only allow clone() for threads; process forks and namespace flags fail.
  emit(0x15, 0, 5, policy.clone);
  emit(0x20, 0, 0, 16);
  emit(0x45, 1, 0, CLONE_THREAD);
  emit(0x06, 0, 0, SECCOMP_RET_ERRNO | EPERM);
  emit(0x45, 0, 1, CLONE_NEW_NAMESPACE_MASK);
  emit(0x06, 0, 0, SECCOMP_RET_ERRNO | EPERM);
  emit(0x20, 0, 0, 0);

  for (const syscallNumber of policy.fork) deny(syscallNumber);
  deny(policy.ptrace, ENOSYS);
  deny(policy.unshare, EPERM);
  for (const syscallNumber of policy.denied) {
    deny(syscallNumber, syscallNumber === policy.ptrace ? ENOSYS : EPERM);
  }
  deny(policy.clone3, ENOSYS);
  emit(0x06, 0, 0, SECCOMP_RET_ALLOW);

  const program = Buffer.alloc(instructions.length * 8);
  instructions.forEach((instruction, index) => {
    const offset = index * 8;
    program.writeUInt16LE(instruction.code, offset);
    program.writeUInt8(instruction.jt, offset + 2);
    program.writeUInt8(instruction.jf, offset + 3);
    program.writeUInt32LE(instruction.k, offset + 4);
  });
  return program;
}

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail("invalid_input", field + " must be a plain object.");
  }
  return value;
}

function integerInRange(value, minimum, maximum, field) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    fail("invalid_config", field + " is outside its permitted range.");
  }
  return value;
}

function resolveExecutable(name, suppliedPath) {
  const candidates = [];
  if (suppliedPath !== undefined) {
    if (typeof suppliedPath !== "string" || !isAbsolute(suppliedPath)) {
      fail("invalid_config", name + " path must be absolute.");
    }
    candidates.push(suppliedPath);
  } else {
    for (const directory of (process.env.PATH || "/usr/bin:/bin").split(":")) {
      if (directory) candidates.push(join(directory, name));
    }
  }
  for (const candidate of candidates) {
    try {
      accessSync(candidate, fsConstants.X_OK);
      const actual = realpathSync(candidate);
      if (statSync(actual).isFile()) return actual;
    } catch {
      // Keep searching. No shell lookup or PATH is passed into the sandbox.
    }
  }
  fail("sandbox_unavailable", "Required Linux isolation executable is unavailable: " + name + ".");
}

function resolveRuntimeLibraries(nodePath, lddPath) {
  let output;
  try {
    output = execFileSync(lddPath, [nodePath], {
      encoding: "utf8",
      timeout: 5_000,
      env: { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" },
      maxBuffer: 256 * 1024,
    });
  } catch {
    fail("sandbox_unavailable", "The Node runtime's dynamic libraries could not be inspected.");
  }
  if (/\bnot found\b/.test(output) || /not a dynamic executable/i.test(output)) {
    fail("sandbox_unavailable", "The Node runtime has unresolved or unsupported dynamic libraries.");
  }
  const libraries = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/=>\s+(\/[^\s()]+)/) || line.match(/^\s*(\/[^\s()]+)\s+\(/);
    if (match) libraries.push(match[1]);
  }
  if (!libraries.length) fail("sandbox_unavailable", "No Node runtime library paths were discovered.");

  const mounts = new Map();
  for (const libraryPath of libraries) {
    let actual;
    try {
      actual = realpathSync(libraryPath);
      if (!statSync(actual).isFile()) fail("sandbox_unavailable", "A Node runtime dependency is not a regular file.");
    } catch {
      fail("sandbox_unavailable", "A Node runtime dependency could not be resolved.");
    }
    const targetDirectory = dirname(libraryPath);
    const sourceDirectory = dirname(actual);
    if (targetDirectory === "/" || sourceDirectory === "/") {
      fail("sandbox_unavailable", "A Node runtime dependency resolved to an unsafe root directory.");
    }
    const previous = mounts.get(targetDirectory);
    if (previous && previous !== sourceDirectory) {
      fail("sandbox_unavailable", "Conflicting Node runtime library mount paths were discovered.");
    }
    mounts.set(targetDirectory, sourceDirectory);
  }

  return [...mounts.entries()]
    .map(([target, source]) => Object.freeze({ target, source }))
    .sort((left, right) => left.target.split(sep).length - right.target.split(sep).length);
}

function addDirectoryAndParents(set, directory) {
  let current = resolve(directory);
  while (current !== "/") {
    set.add(current);
    current = dirname(current);
  }
}

function assertPrivateDirectory(path, field) {
  try {
    const linkMetadata = lstatSync(path);
    if (linkMetadata.isSymbolicLink() || !linkMetadata.isDirectory()) {
      fail("invalid_config", field + " must be a real directory, not a symlink.");
    }
    const actual = realpathSync(path);
    const metadata = statSync(actual);
    if ((metadata.mode & 0o022) !== 0) {
      fail("invalid_config", field + " must not be group- or world-writable.");
    }
    return actual;
  } catch (error) {
    if (error instanceof EntityCoreSchedulerOsSandboxError) throw error;
    fail("invalid_config", field + " does not exist or cannot be inspected.");
  }
}

function assertPrivateModule(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath || relativePath.includes("\\")
    || isAbsolute(relativePath) || relativePath.split("/").some(part =>
      !part || part === "." || part === "..")) {
    fail("invalid_config", "Capability modules must use a safe relative POSIX path.");
  }
  if (!relativePath.endsWith(".mjs")) {
    fail("invalid_config", "Capability modules must be pre-bundled .mjs files.");
  }
  const parts = relativePath.split("/");
  let current = root;
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index]);
    let metadata;
    try {
      metadata = lstatSync(current);
    } catch {
      fail("invalid_config", "An allowlisted capability module does not exist.");
    }
    if (metadata.isSymbolicLink()) {
      fail("invalid_config", "Capability module paths must not contain symlinks.");
    }
    if (index < parts.length - 1
      && (!metadata.isDirectory() || (metadata.mode & 0o022) !== 0)) {
      fail("invalid_config", "Capability module parent directories must be real, non-shared-writable directories.");
    }
  }
  const actual = realpathSync(current);
  const relativeActual = relative(root, actual);
  if (!relativeActual || relativeActual.startsWith(".." + sep) || relativeActual === ".." || isAbsolute(relativeActual)) {
    fail("invalid_config", "Capability module resolved outside its configured root.");
  }
  const metadata = statSync(actual);
  if (!metadata.isFile() || (metadata.mode & 0o022) !== 0) {
    fail("invalid_config", "Capability module must be a non-shared-writable regular file.");
  }
  return actual;
}

function safeString(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    fail("invalid_input", field + " must contain 1 to " + maximum + " characters.");
  }
  return value.trim();
}

function canonicalDeadline(value) {
  if (typeof value !== "string") {
    fail("invalid_input", "record.deadlineAt must be a canonical UTC timestamp.");
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) {
    fail("invalid_input", "record.deadlineAt must be a canonical UTC timestamp.");
  }
  return parsed;
}

function redactString(value) {
  let output = value;
  for (const pattern of TOKEN_PATTERNS) output = output.replace(pattern, "[REDACTED]");
  return output;
}

function redactValue(value, depth = 0) {
  if (depth > 16) fail("invalid_output", "Sandbox output exceeded the maximum object depth.");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("invalid_output", "Sandbox output contains a non-finite number.");
    return value;
  }
  if (typeof value === "string") {
    if (Buffer.byteLength(value, "utf8") > 250_000) {
      fail("invalid_output", "A sandbox output string exceeds its permitted size.");
    }
    return redactString(value);
  }
  if (Array.isArray(value)) {
    if (value.length > 200) fail("invalid_output", "A sandbox output array exceeds its permitted length.");
    return value.map(item => redactValue(item, depth + 1));
  }
  plainObject(value, "sandbox output value");
  const keys = Object.keys(value);
  if (keys.length > 200) fail("invalid_output", "A sandbox output object exceeds its permitted field count.");
  const result = Object.create(null);
  for (const key of keys.sort()) {
    if (key === "__proto__" || key === "prototype" || key === "constructor") {
      fail("invalid_output", "Sandbox output contains a prohibited object key.");
    }
    if (key.length > 120) fail("invalid_output", "Sandbox output contains an oversized field name.");
    result[key] = SECRET_KEY.test(key) ? "[REDACTED]" : redactValue(value[key], depth + 1);
  }
  return result;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function normalizeSandboxArtifacts(value) {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value) || value.length > MAX_SANDBOX_ARTIFACT_COUNT) {
    fail("invalid_output", "Sandbox artifacts must be an array of at most ten text artifacts.");
  }
  let totalBytes = 0;
  const names = new Set();
  const artifacts = value.map((entry, index) => {
    const artifact = plainObject(entry, "sandbox artifact " + (index + 1));
    const keys = Object.keys(artifact).sort();
    if (keys.join(",") !== "content,mediaType,name") {
      fail("invalid_output", "Sandbox artifacts may contain only name, mediaType and content.");
    }
    if (typeof artifact.name !== "string" || artifact.name.length > 96) {
      fail("invalid_output", "Sandbox artifact names must be bounded file names.");
    }
    const match = artifact.name.match(/^([A-Za-z0-9][A-Za-z0-9._-]{0,79})\.(txt|md|csv|json)$/);
    if (!match || match[1].includes("..")) {
      fail("invalid_output", "Sandbox artifact names must be simple .txt, .md, .csv or .json file names without paths.");
    }
    if (names.has(artifact.name)) fail("invalid_output", "Sandbox artifact names must be unique.");
    names.add(artifact.name);

    if (typeof artifact.mediaType !== "string"
      || !Object.hasOwn(SANDBOX_ARTIFACT_TYPES, artifact.mediaType)
      || SANDBOX_ARTIFACT_TYPES[artifact.mediaType] !== match[2]) {
      fail("invalid_output", "Sandbox artifact media types must match the supported text file extension.");
    }
    if (typeof artifact.content !== "string") {
      fail("invalid_output", "Sandbox text artifacts must contain UTF-8 text content.");
    }
    if ([...artifact.content].some(character => {
      const code = character.codePointAt(0);
      return (code >= 0xd800 && code <= 0xdfff)
        || (code <= 0x08) || code === 0x0b || code === 0x0c
        || (code >= 0x0e && code <= 0x1f) || code === 0x7f;
    })) {
      fail("invalid_output", "Sandbox artifact content contains invalid Unicode or prohibited control characters.");
    }
    const inputBytes = Buffer.byteLength(artifact.content, "utf8");
    if (inputBytes > MAX_SANDBOX_ARTIFACT_BYTES) {
      fail("invalid_output", "A sandbox artifact exceeds the 128 KiB per-artifact limit.");
    }

    let content = artifact.content.replace(/\r\n?/g, "\n");
    if (artifact.mediaType === "application/json") {
      let jsonValue;
      try { jsonValue = JSON.parse(content); }
      catch { fail("invalid_output", "A JSON sandbox artifact is not valid JSON."); }
      content = canonicalJson(redactValue(jsonValue));
    } else {
      content = redactString(content);
    }

    const bytes = Buffer.from(content, "utf8");
    if (bytes.length > MAX_SANDBOX_ARTIFACT_BYTES) {
      fail("invalid_output", "A normalized sandbox artifact exceeds the 128 KiB per-artifact limit.");
    }
    totalBytes += bytes.length;
    if (totalBytes > MAX_SANDBOX_ARTIFACT_TOTAL_BYTES) {
      fail("invalid_output", "Sandbox artifacts exceed the 512 KiB aggregate export limit.");
    }
    const sha256 = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    return Object.freeze({
      name: artifact.name,
      mediaType: artifact.mediaType,
      content,
      bytes: bytes.length,
      sha256,
    });
  });
  return Object.freeze(artifacts);
}

function makeBwrapArguments(config, modulePath, limits) {
  const directorySet = new Set(["/runtime", "/runtime/node", "/runtime/modules", "/workspace", "/workspace/tmp", "/dev", "/proc"]);
  for (const mount of config.libraryMounts) addDirectoryAndParents(directorySet, mount.target);

  const directories = [...directorySet]
    .filter(path => path !== "/")
    .sort((left, right) => left.split(sep).length - right.split(sep).length || left.localeCompare(right));

  const args = [
    "--die-with-parent",
    "--new-session",
    "--unshare-user",
    "--unshare-pid",
    "--unshare-ipc",
    "--unshare-uts",
    "--unshare-net",
    "--cap-drop", "ALL",
    "--hostname", "darkfinmo-s3-sandbox",
    "--seccomp", "3",
  ];
  for (const directory of directories) args.push("--dir", directory);

  args.push("--ro-bind", config.nodeDirectory, "/runtime/node");
  args.push("--ro-bind", config.moduleRoot, "/runtime/modules");
  for (const mount of config.libraryMounts) args.push("--ro-bind", mount.source, mount.target);

  args.push(
    "--dev", "/dev",
    "--proc", "/proc",
    "--size", String(limits.workspaceBytes),
    "--tmpfs", "/workspace",
    "--dir", "/workspace/tmp",
    "--chdir", "/workspace",
    "--clearenv",
    "--setenv", "PATH", "/nonexistent",
    "--setenv", "HOME", "/workspace",
    "--setenv", "TMPDIR", "/workspace/tmp",
    "--setenv", "LANG", "C",
    "--setenv", "LC_ALL", "C",
    "--setenv", "TZ", "UTC",
    "--remount-ro", "/",
    "--",
    "/runtime/node/" + config.nodeName,
    "--permission",
    ...["/runtime", "/workspace", "/proc", "/dev", ...config.libraryReadRoots]
      .map(path => "--allow-fs-read=" + path),
    "--allow-fs-write=/workspace",
    "--allow-worker",
    "--max-old-space-size=" + limits.heapMb,
    "--input-type=module",
    "-e",
    config.workerBootstrap,
    modulePath,
  );
  return args;
}

function cgroupText(path, file) {
  try { return readFileSync(join(path, file), "utf8").trim(); }
  catch { fail("sandbox_unavailable", "The delegated cgroup v2 control " + file + " is unavailable."); }
}

function assertDelegatedCgroupRoot(path) {
  if (typeof path !== "string" || !isAbsolute(path)) {
    fail("invalid_config", "cgroupRoot must be an absolute delegated cgroup v2 directory.");
  }
  let actual;
  try {
    const link = lstatSync(path);
    if (link.isSymbolicLink() || !link.isDirectory()) fail("invalid_config", "cgroupRoot must be a real directory, not a symlink.");
    actual = realpathSync(path);
    if (!actual.startsWith("/sys/fs/cgroup/") || actual === "/sys/fs/cgroup") {
      fail("invalid_config", "cgroupRoot must be a dedicated delegated child of the cgroup v2 mount.");
    }
    if ((statSync(actual).mode & 0o022) !== 0) fail("invalid_config", "cgroupRoot must not be group- or world-writable.");
    accessSync(actual, fsConstants.W_OK);
  } catch (error) {
    if (error instanceof EntityCoreSchedulerOsSandboxError) throw error;
    fail("sandbox_unavailable", "The delegated cgroup v2 directory cannot be inspected or written.");
  }
  const available = new Set(cgroupText(actual, "cgroup.controllers").split(/\s+/).filter(Boolean));
  const enabled = new Set(cgroupText(actual, "cgroup.subtree_control").split(/\s+/).filter(Boolean));
  for (const controller of ["cpu", "memory", "pids"]) {
    if (!available.has(controller) || !enabled.has(controller)) {
      fail("sandbox_unavailable", "The delegated cgroup v2 subtree must enable cpu, memory and pids controllers.");
    }
  }
  return actual;
}

function memoryOomKillCount(path) {
  const line = cgroupText(path, "memory.events").split(/\r?\n/).find(item => item.startsWith("oom_kill "));
  const value = line ? Number(line.split(/\s+/)[1]) : NaN;
  if (!Number.isSafeInteger(value) || value < 0) fail("sandbox_unavailable", "The task cgroup did not expose a valid OOM-kill counter.");
  return value;
}

function createTaskCgroup(root, limits) {
  const path = join(root, "darkfinmo-task-" + randomUUID());
  try {
    mkdirSync(path, { mode: 0o700 });
    writeFileSync(join(path, "memory.max"), String(limits.memoryMaxBytes));
    writeFileSync(join(path, "memory.swap.max"), "0");
    writeFileSync(join(path, "pids.max"), String(limits.pidsMax));
    writeFileSync(join(path, "cpu.max"), String(limits.cpuQuotaMicros) + " 100000");
    for (const [file, expected] of [
      ["memory.max", String(limits.memoryMaxBytes)],
      ["memory.swap.max", "0"],
      ["pids.max", String(limits.pidsMax)],
      ["cpu.max", String(limits.cpuQuotaMicros) + " 100000"],
    ]) {
      if (cgroupText(path, file) !== expected) fail("sandbox_unavailable", "The task cgroup did not apply the requested " + file + " limit.");
    }
    cgroupText(path, "cgroup.procs");
    cgroupText(path, "cgroup.events");
    cgroupText(path, "memory.events");
    accessSync(join(path, "cgroup.kill"), fsConstants.W_OK);
    return Object.freeze({ path, initialOomKillCount: memoryOomKillCount(path) });
  } catch (error) {
    try { rmdirSync(path); } catch { /* Preserve the resource-control failure. */ }
    if (error instanceof EntityCoreSchedulerOsSandboxError) throw error;
    fail("sandbox_unavailable", "A private per-task cgroup could not be created with enforced resource limits.");
  }
}

function attachProcessToCgroup(cgroup, pid) {
  writeFileSync(join(cgroup.path, "cgroup.procs"), String(pid));
  const members = cgroupText(cgroup.path, "cgroup.procs").split(/\s+/).filter(Boolean);
  if (!members.includes(String(pid))) {
    fail("sandbox_unavailable", "The sandbox launcher could not be confirmed inside its task cgroup.");
  }
}

async function destroyTaskCgroup(cgroup) {
  let populated = true;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const events = cgroupText(cgroup.path, "cgroup.events");
    const state = events.match(/(?:^|\n)populated ([01])(?:\n|$)/);
    if (!state) fail("sandbox_unavailable", "The task cgroup did not expose a valid populated state.");
    populated = state[1] === "1";
    if (!populated) break;
    writeFileSync(join(cgroup.path, "cgroup.kill"), "1");
    await new Promise(resolvePromise => setTimeout(resolvePromise, 10));
  }
  if (populated) fail("sandbox_process_tree_not_empty", "The sandbox cgroup still contained processes after hard termination.");
  const oomKillCount = memoryOomKillCount(cgroup.path);
  try { rmdirSync(cgroup.path); }
  catch { fail("sandbox_cgroup_cleanup_failed", "The empty per-task cgroup could not be removed."); }
  return Object.freeze({ oomKilled: oomKillCount > cgroup.initialOomKillCount, oomKillCount });
}
function spawnIsolated(inputBytes, options, signal) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_aborted", "Sandbox execution was cancelled before process start."));
      return;
    }
    let cgroup;
    try { cgroup = createTaskCgroup(options.cgroupRoot, options.cgroupLimits); }
    catch (error) { rejectPromise(error); return; }

    const child = spawn(options.shellPath, [
      "-c",
      "IFS= read -r _ || exit 125; exec \"$@\"",
      "darkfinmo-cgroup-gate",
      options.prlimitPath,
      ...options.arguments,
    ], {
      cwd: "/",
      env: { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      detached: true,
      windowsHide: true,
    });
    let settled = false;
    let terminationReason = null;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdoutChunks = [];
    const captureTestDiagnostics = process.env.DARKFINMO_SANDBOX_TEST_DIAGNOSTICS === "1";
    const stderrChunks = [];
    let timeoutHandle = null;

    const cleanup = () => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (signal) signal.removeEventListener("abort", onAbort);
    };
    const rejectAfterCleanup = async error => {
      if (settled) return;
      settled = true;
      cleanup();
      try { await destroyTaskCgroup(cgroup); } catch { /* Preserve the original fail-closed error. */ }
      rejectPromise(error);
    };
    const killProcessGroup = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* The cgroup kill remains authoritative. */ }
    };
    const terminate = reason => {
      if (terminationReason === null) terminationReason = reason;
      try { writeFileSync(join(cgroup.path, "cgroup.kill"), "1"); } catch { /* Process-group kill is the fallback for launcher setup only. */ }
      killProcessGroup();
    };
    const onAbort = () => terminate("aborted");
    child.stdio[3].once("error", () => terminate("seccomp_setup_failed"));

    child.once("error", () => {
      void rejectAfterCleanup(new EntityCoreSchedulerOsSandboxError(
        "sandbox_start_failed",
        "The OS sandbox process could not be started inside its task cgroup.",
      ));
    });
    child.once("spawn", () => {
      try {
        attachProcessToCgroup(cgroup, child.pid);
        child.stdio[3].end(options.seccompProgram);
        child.stdin.write("\n");
        child.stdin.end(inputBytes);
      } catch {
        terminate("cgroup_setup_failed");
      }
    });
    child.stdout.on("data", chunk => {
      if (terminationReason) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > options.maxOutputBytes) { terminate("output_limit"); return; }
      stdoutChunks.push(chunk);
    });
    child.stderr.on("data", chunk => {
      if (terminationReason) return;
      stderrBytes += chunk.length;
      if (captureTestDiagnostics && stderrBytes <= options.maxStderrBytes) stderrChunks.push(chunk);
      if (stderrBytes > options.maxStderrBytes) terminate("stderr_limit");
    });
    child.once("close", async (code, exitSignal) => {
      if (settled) return;
      let cleanupResult;
      try { cleanupResult = await destroyTaskCgroup(cgroup); }
      catch {
        await rejectAfterCleanup(new EntityCoreSchedulerOsSandboxError(
          "sandbox_cgroup_cleanup_failed",
          "The per-task cgroup could not be confirmed empty and removed after execution.",
        ));
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      if (cleanupResult.oomKilled) {
        rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_memory_limit", "The task exceeded its kernel-enforced memory limit and was killed."));
      } else if (terminationReason === "aborted") {
        rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_aborted", "Sandbox execution was cancelled and its entire task cgroup was killed."));
      } else if (terminationReason === "timeout") {
        rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_timeout", "Sandbox execution exceeded its wall-time limit and its entire task cgroup was killed."));
      } else if (terminationReason === "output_limit" || terminationReason === "stderr_limit") {
        rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_output_limit", "Sandbox output exceeded its configured byte limit."));
      } else if (terminationReason === "cgroup_setup_failed" || terminationReason === "seccomp_setup_failed") {
        rejectPromise(new EntityCoreSchedulerOsSandboxError("sandbox_unavailable", "The sandbox launcher could not be placed in its task cgroup or receive the seccomp program."));
      } else if (code !== 0) {
        const diagnostic = captureTestDiagnostics
          ? redactString(Buffer.concat(stderrChunks).toString("utf8")).replace(/[\r\n\t]+/g, " ").slice(0, 500)
          : "";
        rejectPromise(new EntityCoreSchedulerOsSandboxError(
          "sandbox_process_failed",
          "The OS sandbox exited unsuccessfully; process output was withheld."
            + (diagnostic ? " Test-only diagnostic: " + diagnostic : ""),
        ));
      } else {
        resolvePromise({ stdout: Buffer.concat(stdoutChunks), stdoutBytes, stderrBytes, exitSignal });
      }
    });

    if (signal) { signal.addEventListener("abort", onAbort, { once: true }); if (signal.aborted) onAbort(); }
    timeoutHandle = setTimeout(() => terminate("timeout"), options.timeoutMs);
    child.stdin.on("error", () => {});
  });
}
const WORKER_BOOTSTRAP = [
  "import { pathToFileURL } from 'node:url';",
  "let raw = '';",
  "for await (const chunk of process.stdin) { raw += chunk.toString('utf8'); }",
  "const input = JSON.parse(raw);",
  "const imported = await import(pathToFileURL(process.argv[1]).href);",
  "const capability = typeof imported.default === 'function' ? imported.default : imported.execute;",
  "if (typeof capability !== 'function') throw new Error('Capability module must export a default function or execute function.');",
  "const result = await capability(Object.freeze({",
  "  task: input.task, payload: input.payload, authority: input.authority,",
  "  budget: input.budget, workspacePath: '/workspace'",
  "}));",
  "if (!result || typeof result !== 'object' || Array.isArray(result) || !Object.hasOwn(result, 'deliverable')) {",
  "  throw new Error('Capability output must contain a deliverable field.');",
  "}",
  "const output = JSON.stringify({ deliverable: result.deliverable, evidence: result.evidence ?? [], artifacts: result.artifacts ?? [] });",
  "if (typeof output !== 'string') throw new Error('Capability output is not JSON serializable.');",
  "process.stdout.write(output);",
].join("\n");

export function createEntityCoreSchedulerOsSandboxExecutor(options) {
  plainObject(options, "OS sandbox options");
  const moduleRoot = assertPrivateDirectory(options.moduleRoot, "moduleRoot");
  if (process.platform !== "linux") {
    fail("sandbox_unavailable", "The OS sandbox is supported only on Linux; no in-process fallback is provided.");
  }
  plainObject(options.capabilityModules, "capabilityModules");
  if (typeof options.storeDeliverable !== "function") {
    fail("invalid_config", "storeDeliverable must be an owner-scoped atomic evidence writer.");
  }

  const registry = new Map();
  for (const [capabilityId, relativePath] of Object.entries(options.capabilityModules)) {
    const id = safeString(capabilityId, "capability ID", 120);
    if (registry.has(id)) fail("invalid_config", "Duplicate capability IDs are not allowed.");
    registry.set(id, assertPrivateModule(moduleRoot, relativePath));
  }
  if (registry.size === 0) fail("invalid_config", "At least one allowlisted capability module is required.");
  const cgroupRoot = assertDelegatedCgroupRoot(options.cgroupRoot);
  const shellPath = resolveExecutable("sh", options.shellPath ?? "/bin/sh");
  const seccompProgram = createEntityCoreSchedulerOsSeccompProgram();

  const nodePath = realpathSync(options.nodePath ?? process.execPath);
  const nodeDirectory = dirname(nodePath);
  const bwrapPath = resolveExecutable("bwrap", options.bwrapPath);
  const prlimitPath = resolveExecutable("prlimit", options.prlimitPath);
  const lddPath = resolveExecutable("ldd", options.lddPath);
  const libraryMounts = resolveRuntimeLibraries(nodePath, lddPath);
  const libraryReadRoots = [...new Set(libraryMounts.map(item => item.target))];

  const config = {
    nodeDirectory,
    nodeName: nodePath.slice(nodePath.lastIndexOf(sep) + 1),
    prlimitPath,
    libraryMounts,
    libraryReadRoots,
    moduleRoot,
    workerBootstrap: WORKER_BOOTSTRAP,
    storeDeliverable: options.storeDeliverable,
    seccompProgram,
  };

  const maxLimits = {
    maxWallTimeMs: options.limits?.maxWallTimeMs ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxWallTimeMs,
    maxInputBytes: options.limits?.maxInputBytes ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxInputBytes,
    maxOutputBytes: options.limits?.maxOutputBytes ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxOutputBytes,
    workspaceBytes: options.limits?.workspaceBytes ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxWorkspaceBytes,
    heapMb: options.limits?.heapMb ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxHeapMb,
    maxOpenFiles: options.limits?.maxOpenFiles ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxOpenFiles,
    maxStderrBytes: options.limits?.maxStderrBytes ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxStderrBytes,
    maxMemoryMb: options.limits?.maxMemoryMb ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxMemoryMb,
    maxProcesses: options.limits?.maxProcesses ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.maxProcesses,
    cpuQuotaPercent: options.limits?.cpuQuotaPercent ?? ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS.cpuQuotaPercent,
  };
  integerInRange(maxLimits.maxWallTimeMs, 1_000, 300_000, "limits.maxWallTimeMs");
  integerInRange(maxLimits.maxInputBytes, 1_024, 4_000_000, "limits.maxInputBytes");
  integerInRange(maxLimits.maxOutputBytes, 1_024, 1_000_000, "limits.maxOutputBytes");
  integerInRange(maxLimits.workspaceBytes, 1_048_576, 256 * 1024 * 1024, "limits.workspaceBytes");
  integerInRange(maxLimits.heapMb, 16, 256, "limits.heapMb");
  integerInRange(maxLimits.maxOpenFiles, 16, 256, "limits.maxOpenFiles");
  integerInRange(maxLimits.maxStderrBytes, 0, 65_536, "limits.maxStderrBytes");
  integerInRange(maxLimits.maxMemoryMb, 64, 4_096, "limits.maxMemoryMb");
  integerInRange(maxLimits.maxProcesses, 8, 256, "limits.maxProcesses");
  integerInRange(maxLimits.cpuQuotaPercent, 10, 400, "limits.cpuQuotaPercent");

  const cgroupLimits = Object.freeze({
    memoryMaxBytes: maxLimits.maxMemoryMb * 1024 * 1024,
    pidsMax: maxLimits.maxProcesses,
    cpuQuotaMicros: maxLimits.cpuQuotaPercent * 1_000,
  });
  const resourceLimits = Object.freeze({
    perTaskCgroup: true,
    memoryMaxBytes: cgroupLimits.memoryMaxBytes,
    memorySwapMaxBytes: 0,
    pidsMax: cgroupLimits.pidsMax,
    cpuQuotaPercent: maxLimits.cpuQuotaPercent,
  });

  const finalArguments = (modulePath, timeoutMs) => {
    const bwrapArgs = makeBwrapArguments(config, modulePath, maxLimits);
    const cpu = Math.ceil(timeoutMs / 1_000);
    return [
      "--cpu=" + cpu + ":" + cpu,
      "--fsize=" + maxLimits.workspaceBytes + ":" + maxLimits.workspaceBytes,
      "--nofile=" + maxLimits.maxOpenFiles + ":" + maxLimits.maxOpenFiles,
      "--core=0:0",
      "--",
      resolveExecutable("bwrap", options.bwrapPath),
      ...bwrapArgs,
    ];
  };

  return async function executeInOsSandbox(request) {
    plainObject(request, "sandbox execution request");
    const record = plainObject(request.record, "task record");
    const budget = plainObject(request.budget, "task budget");
    const deadlineAtMs = canonicalDeadline(record.deadlineAt);
    const signal = request.signal;
    if (!signal || typeof signal.aborted !== "boolean" || typeof signal.addEventListener !== "function") {
      fail("invalid_input", "An AbortSignal is required for every sandbox execution.");
    }
    if (signal.aborted) fail("sandbox_aborted", "Sandbox execution was cancelled before start.");
    if (!Array.isArray(record.capabilityIds) || record.capabilityIds.length !== 1) {
      fail("unsupported_capabilities", "The OS sandbox accepts exactly one pre-authorized capability per task.");
    }
    const capabilityId = safeString(record.capabilityIds[0], "capability ID", 120);
    const moduleFile = registry.get(capabilityId);
    if (!moduleFile) fail("capability_not_allowlisted", "The requested capability is not present in the trusted module registry.");

    const taskBudget = Object.freeze({
      wallTimeMs: integerInRange(budget.wallTimeMs, 1, 300_000, "budget.wallTimeMs"),
      maxToolInvocations: integerInRange(budget.maxToolInvocations, 0, Number.MAX_SAFE_INTEGER, "budget.maxToolInvocations"),
      maxNetworkBytes: integerInRange(budget.maxNetworkBytes, 0, Number.MAX_SAFE_INTEGER, "budget.maxNetworkBytes"),
      maxInputBytes: integerInRange(budget.maxInputBytes, 1, 4_000_000, "budget.maxInputBytes"),
      maxOutputBytes: integerInRange(budget.maxOutputBytes, 1, 1_000_000, "budget.maxOutputBytes"),
      maxModelTokens: integerInRange(budget.maxModelTokens, 0, Number.MAX_SAFE_INTEGER, "budget.maxModelTokens"),
    });
    if (taskBudget.maxToolInvocations < 1) fail("budget_exceeded", "The task does not permit one capability invocation.");
    const limits = {
      maxInputBytes: Math.min(maxLimits.maxInputBytes, taskBudget.maxInputBytes),
      maxOutputBytes: Math.min(maxLimits.maxOutputBytes, taskBudget.maxOutputBytes),
    };

    const sandboxInput = {
      task: {
        ownerId: safeString(record.ownerId, "ownerId"),
        taskId: safeString(record.taskId, "taskId"),
        rootTaskId: safeString(record.rootTaskId, "rootTaskId"),
        agentId: safeString(record.agentId, "agentId"),
        capabilityIds: record.capabilityIds,
        permissionCeiling: record.permissionCeiling,
        toolAllowlist: record.toolAllowlist,
        deadlineAt: record.deadlineAt,
        idempotencyKey: record.idempotencyKey,
      },
      payload: request.payload === undefined ? null : redactValue(request.payload),
      authority: request.authority === undefined ? Object.create(null) : redactValue(request.authority),
      budget: taskBudget,
    };
    let inputText;
    try {
      inputText = JSON.stringify(sandboxInput);
      if (typeof inputText !== "string") throw new Error("empty");
    } catch {
      fail("invalid_input", "The task payload could not be represented as bounded JSON.");
    }
    const inputBytes = Buffer.from(inputText, "utf8");
    if (inputBytes.length > limits.maxInputBytes) {
      fail("input_too_large", "Task input exceeds the sandbox input-byte limit.");
    }

    const moduleRelative = relative(moduleRoot, moduleFile);
    const modulePath = "/runtime/modules/" + moduleRelative.split(sep).join("/");
    const timeoutMs = Math.min(
      maxLimits.maxWallTimeMs,
      taskBudget.wallTimeMs,
      deadlineAtMs - Date.now(),
    );
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
      fail("task_deadline_expired", "Task deadline expired before the sandbox could start.");
    }
    const startedAt = performance.now();
    const processResult = await spawnIsolated(inputBytes, {
      shellPath,
      cgroupRoot,
      cgroupLimits,
      seccompProgram: config.seccompProgram,
      prlimitPath,
      arguments: finalArguments(modulePath, timeoutMs),
      timeoutMs,
      maxOutputBytes: limits.maxOutputBytes,
      maxStderrBytes: maxLimits.maxStderrBytes,
    }, signal);
    const outputText = processResult.stdout.toString("utf8");
    let parsed;
    try { parsed = JSON.parse(outputText); } catch {
      fail("invalid_output", "The sandbox did not return one valid JSON result; process output was withheld.");
    }
    plainObject(parsed, "sandbox result");
    if (!Object.hasOwn(parsed, "deliverable")) fail("invalid_output", "Sandbox result omitted its deliverable.");
    if (parsed.evidence !== undefined && !Array.isArray(parsed.evidence)) {
      fail("invalid_output", "Sandbox evidence output must be an array.");
    }
    const deliverable = redactValue(parsed.deliverable);
    const evidence = redactValue(parsed.evidence ?? []);
    const artifacts = normalizeSandboxArtifacts(parsed.artifacts);
    const canonicalArtifact = canonicalJson({ deliverable, evidence, artifacts });
    const artifactBytes = Buffer.byteLength(canonicalArtifact, "utf8");
    if (artifactBytes > limits.maxOutputBytes) fail("output_too_large", "Redacted deliverable exceeds its output-byte limit.");
    const deliverableDigest = "sha256:" + createHash("sha256").update(canonicalArtifact).digest("hex");
    const sandboxUsage = Object.freeze({
      toolInvocations: 1,
      networkBytes: 0,
      inputBytes: inputBytes.length,
      outputBytes: processResult.stdoutBytes,
      modelTokens: 0,
    });
    const elapsedBeforePersistenceMs = Math.ceil(performance.now() - startedAt);
    if (elapsedBeforePersistenceMs > taskBudget.wallTimeMs || Date.now() >= deadlineAtMs || signal.aborted) {
      fail("sandbox_timeout", "The sandbox exceeded the task wall-time budget or deadline before evidence persistence.");
    }

    let stored;
    try {
      stored = await config.storeDeliverable(Object.freeze({
        ownerId: record.ownerId,
        taskId: record.taskId,
        idempotencyKey: record.idempotencyKey,
        capabilityId,
        deliverable,
        evidence,
        artifacts,
        deliverableDigest,
        deadlineAt: record.deadlineAt,
        budget: taskBudget,
        executionUsage: sandboxUsage,
        resourceLimits,
        signal,
      }));
    } catch {
      fail("evidence_persist_failed", "The owner-scoped deliverable writer did not confirm an atomic evidence commit.");
    }
    plainObject(stored, "stored deliverable receipt");
    if (!Array.isArray(stored.evidenceRefs) || stored.evidenceRefs.length < 1 || stored.evidenceRefs.length > 40) {
      fail("missing_evidence", "The owner-scoped deliverable writer must return between one and forty durable evidence references.");
    }
    const evidenceRefs = [...new Set(stored.evidenceRefs.map(value => safeString(value, "evidence reference")))];
    if (!evidenceRefs.length) fail("missing_evidence", "The owner-scoped deliverable writer returned no durable evidence references.");
    const returnedArtifactReceipts = stored.artifactReceipts;
    if (!Array.isArray(returnedArtifactReceipts) || returnedArtifactReceipts.length !== artifacts.length) {
      fail("artifact_persist_failed", "The owner-scoped writer must return one verified receipt for every exported artifact.");
    }
    const artifactRefs = returnedArtifactReceipts.map((value, index) => {
      const receipt = plainObject(value, "artifact persistence receipt");
      if (Object.keys(receipt).sort().join(",") !== "bytes,name,ref,sha256") {
        fail("artifact_persist_failed", "An artifact persistence receipt has an invalid shape.");
      }
      const artifact = artifacts[index];
      const name = safeString(receipt.name, "artifact receipt name", 96);
      const ref = safeString(receipt.ref, "artifact reference");
      const sha256 = safeString(receipt.sha256, "artifact receipt digest", 80);
      integerInRange(receipt.bytes, 0, MAX_SANDBOX_ARTIFACT_BYTES, "artifact receipt bytes");
      if (name !== artifact.name || receipt.bytes !== artifact.bytes || sha256 !== artifact.sha256
        || !/^sha256:[a-f0-9]{64}$/.test(sha256)) {
        fail("artifact_persist_failed", "The persisted artifact name, byte length or SHA-256 does not match the normalized artifact bytes.");
      }
      return ref;
    });
    if (new Set(artifactRefs).size !== artifactRefs.length) {
      fail("artifact_persist_failed", "The owner-scoped writer returned duplicate artifact references.");
    }

    const storeUsage = plainObject(stored.usage, "deliverable writer usage");
    const usageFields = ["toolInvocations", "networkBytes", "inputBytes", "outputBytes", "modelTokens"];
    const usage = {};
    const budgetFields = {
      toolInvocations: "maxToolInvocations",
      networkBytes: "maxNetworkBytes",
      inputBytes: "maxInputBytes",
      outputBytes: "maxOutputBytes",
      modelTokens: "maxModelTokens",
    };
    for (const field of usageFields) {
      integerInRange(storeUsage[field], 0, Number.MAX_SAFE_INTEGER, "stored usage." + field);
      usage[field] = sandboxUsage[field] + storeUsage[field];
      if (!Number.isSafeInteger(usage[field]) || usage[field] > taskBudget[budgetFields[field]]) {
        fail("budget_exceeded", "Sandbox execution and evidence persistence exceeded the " + field + " budget.");
      }
    }
    const elapsedMs = Math.ceil(performance.now() - startedAt);
    if (elapsedMs > taskBudget.wallTimeMs || Date.now() >= deadlineAtMs || signal.aborted) {
      fail("sandbox_timeout", "The sandbox or deliverable commit exceeded the task wall-time budget or absolute deadline.");
    }
    return Object.freeze({
      deliverableDigest,
      evidenceRefs: Object.freeze(evidenceRefs),
      artifactRefs: Object.freeze(artifactRefs),
      usage: Object.freeze(usage),
    });
  };
}
