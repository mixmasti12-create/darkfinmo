import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { before, after } from "node:test";
import { spawnSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { createServer } from "node:net";
import { mkdtemp, mkdir, rm, writeFile, readFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createEntityCoreSchedulerOsSandboxExecutor,
  createEntityCoreSchedulerOsSeccompProgram,
} from "../src/entity-core-scheduler-os-sandbox.mjs";

const REQUIRE_SANDBOX = process.env.DARKFINMO_REQUIRE_OS_SANDBOX === "1";
let root;
let moduleRoot;
let hostSecretPath;
let hostServer;
let hostPort;
let canRunSandbox = false;
let skipReason = "Bubblewrap or unprivileged user namespaces are unavailable.";
let seccompProbeBinary;
const probeSource = "import { writeFile, readFile } from \"node:fs/promises\";\nimport { spawnSync } from \"node:child_process\";\nimport { createConnection } from \"node:net\";\n\nexport default async function probe({ task, payload, authority }) {\n  let hostFileReadBlocked = false;\n  try { await readFile(payload.hostFileProbePath, \"utf8\"); }\n  catch (error) { hostFileReadBlocked = error?.code === \"ERR_ACCESS_DENIED\" || error?.code === \"ENOENT\"; }\n\n  let outsideWriteDenied = false;\n  try { await writeFile(\"/runtime/modules/probe.mjs\", \"tampered\"); }\n  catch (error) { outsideWriteDenied = error?.code === \"ERR_ACCESS_DENIED\" || error?.code === \"EROFS\"; }\n\n  let workspaceInitiallyClean = false;\n  try { await readFile(\"/workspace/probe.txt\", \"utf8\"); }\n  catch (error) { workspaceInitiallyClean = error?.code === \"ENOENT\"; }\n\n  await writeFile(\"/workspace/probe.txt\", \"workspace-ok\");\n  const workspaceReadBack = await readFile(\"/workspace/probe.txt\", \"utf8\");\n\n  let childProcessDenied = false;\n  try {\n    const child = spawnSync(\"/runtime/node/node\", [\"--version\"], { encoding: \"utf8\" });\n    childProcessDenied = child.error?.code === \"ERR_ACCESS_DENIED\";\n  } catch (error) {\n    childProcessDenied = error?.code === \"ERR_ACCESS_DENIED\";\n  }\n\n  let networkReachable = false;\n  try {\n    await new Promise((resolve, reject) => {\n      const socket = createConnection({ host: \"127.0.0.1\", port: payload.hostPort });\n      socket.setTimeout(150);\n      socket.once(\"connect\", () => { socket.destroy(); resolve(); });\n      socket.once(\"error\", reject);\n      socket.once(\"timeout\", () => { socket.destroy(); reject(new Error(\"timeout\")); });\n    });\n    networkReachable = true;\n  } catch {}\n\n  return {\n    deliverable: {\n      taskId: task.taskId,\n      hostFileReadBlocked,\n      outsideWriteDenied,\n      workspaceInitiallyClean,\n      workspaceReadBack,\n      childProcessDenied,\n      hostEnvValue: process.env.DARKFINMO_SANDBOX_TEST_SECRET ?? null,\n      networkReachable,\n      payloadProbeValue: payload.api_key,\n      authorityProbeValue: authority.access_token,\n      apiKey: \"test-value-must-be-redacted\",\n      message: \"Bearer ghp_\" + \"A\".repeat(32)\n    },\n    evidence: [{ kind: \"sandbox-probe\", status: \"passed\" }]\n  };\n}\n";

async function canExecuteBwrap() {
  if (!process.env.DARKFINMO_OS_CGROUP_ROOT) {
    skipReason = "A dedicated delegated cgroup v2 subtree is not configured for this qualification.";
    return false;
  }
  const compiler = spawnSync("cc", ["--version"], { encoding: "utf8", timeout: 3_000 });
  if (compiler.error || compiler.status !== 0) {
    skipReason = "A C compiler is required to qualify the seccomp syscall filter.";
    return false;
  }
  const result = spawnSync("bwrap", [
    "--die-with-parent", "--new-session",
    "--unshare-user", "--unshare-pid", "--unshare-net",
    "--ro-bind", "/usr", "/usr",
    "--ro-bind", "/bin", "/bin",
    "--ro-bind", "/lib", "/lib",
    "--ro-bind", "/lib64", "/lib64",
    "--dev", "/dev",
    "--proc", "/proc",
    "--", "/usr/bin/true",
  ], { encoding: "utf8", timeout: 3_000 });
  if (result.error || result.status !== 0) {
    const diagnostic = [
      result.error?.message,
      result.stderr?.trim(),
      typeof result.status === "number" ? "exit=" + result.status : "",
      result.signal ? "signal=" + result.signal : "",
    ].filter(Boolean).join(" | ").slice(0, 500);
    skipReason = "Bubblewrap namespace preflight failed: " + (diagnostic || "no diagnostic output");
    return false;
  }
  return true;
}

before(async () => {
  canRunSandbox = await canExecuteBwrap();
  if (REQUIRE_SANDBOX && !canRunSandbox) {
    throw new Error("DARKFINMO_REQUIRE_OS_SANDBOX=1 and actual OS namespace preflight failed: " + skipReason);
  }
  if (!canRunSandbox) return;

  root = await mkdtemp(join(tmpdir(), "darkfinmo-os-sandbox-"));
  await chmod(root, 0o700);
  moduleRoot = join(root, "modules");
  await mkdir(moduleRoot, { mode: 0o700 });
  await writeFile(join(moduleRoot, "probe.mjs"), probeSource, { mode: 0o600 });
  seccompProbeBinary = join(root, "seccomp-probe");
  const compiledProbe = spawnSync("cc", ["-O2", "-Wall", "-Wextra", "-x", "c", "-o", seccompProbeBinary, "-"], {
    input: [
      "#define _GNU_SOURCE",
      "#include <errno.h>",
      "#include <sched.h>",
      "#include <sys/ptrace.h>",
      "#include <unistd.h>",
      "int main(void) {",
      "  errno = 0;",
      "  if (fork() != -1 || errno != EPERM) return 41;",
      "  errno = 0;",
      "  if (unshare(CLONE_NEWUSER) != -1 || errno != EPERM) return 42;",
      "  errno = 0;",
      "  if (ptrace(PTRACE_TRACEME, 0, 0, 0) != -1 || errno != ENOSYS) return 43;",
      "  const char output[] = \"seccomp-ok\\n\";",
      "  return write(STDOUT_FILENO, output, sizeof(output) - 1) == (ssize_t)(sizeof(output) - 1) ? 0 : 44;",
      "}",
    ].join("\n"),
    encoding: "utf8",
    timeout: 10_000,
  });
  if (compiledProbe.error || compiledProbe.status !== 0) {
    throw new Error("Could not compile the native seccomp qualification probe: " + String(compiledProbe.stderr || compiledProbe.error || compiledProbe.status));
  }
  hostSecretPath = join(root, "host-secret.txt");
  await writeFile(hostSecretPath, "host-secret-must-not-enter-the-sandbox", { mode: 0o600 });

  hostServer = createServer(socket => {
    socket.end("host-loopback-secret");
  });
  await new Promise((resolve, reject) => {
    hostServer.once("error", reject);
    hostServer.listen(0, "127.0.0.1", resolve);
  });
  hostPort = hostServer.address().port;
});

after(async () => {
  if (hostServer) await new Promise(resolve => hostServer.close(resolve));
  if (root) await rm(root, { recursive: true, force: true });
});

function createExecutor(capture, extraOptions = {}) {
  return createEntityCoreSchedulerOsSandboxExecutor({
    moduleRoot,
    cgroupRoot: process.env.DARKFINMO_OS_CGROUP_ROOT,
    capabilityModules: { "test.sandbox.probe": "probe.mjs" },
    storeDeliverable: async request => {
      capture.push(request);
      return {
        evidenceRefs: ["evidence://owner/task/sandbox-probe"],
        artifactReceipts: request.artifacts.map(artifact => ({
          name: artifact.name,
          ref: "artifact://owner/task/" + artifact.name,
          bytes: artifact.bytes,
          sha256: artifact.sha256,
        })),
        usage: {
          toolInvocations: 0,
          networkBytes: 0,
          inputBytes: 0,
          outputBytes: 0,
          modelTokens: 0,
        },
      };
    },
    limits: {
      maxWallTimeMs: 8_000,
      maxInputBytes: 64 * 1024,
      maxOutputBytes: 64 * 1024,
      workspaceBytes: 4 * 1024 * 1024,
      heapMb: 64,
      maxOpenFiles: 32,
      maxStderrBytes: 4_096,
      maxMemoryMb: 256,
      maxProcesses: 32,
      cpuQuotaPercent: 100,
      ...extraOptions.limits,
    },
    ...extraOptions,
  });
}

function canonicalJsonForTest(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJsonForTest).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + canonicalJsonForTest(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

function request(signal = AbortSignal.timeout(7_000)) {
  return {
    record: {
      ownerId: "11111111-1111-4111-8111-111111111111",
      taskId: "22222222-2222-4222-8222-222222222222",
      rootTaskId: "33333333-3333-4333-8333-333333333333",
      agentId: "data-scout",
      capabilityIds: ["test.sandbox.probe"],
      permissionCeiling: ["public.search.read"],
      toolAllowlist: ["public-search"],
      deadlineAt: new Date(Date.now() + 60_000).toISOString(),
      idempotencyKey: "44444444-4444-4444-8444-444444444444",
    },
    payload: {
      hostFileProbePath: hostSecretPath,
      hostPort,
      query: "isolated namespace probe",
      api_key: "inbound-payload-key-must-not-reach-the-capability",
    },
    authority: {
      decisionId: "permission-1",
      grantedPermissions: ["public.search.read"],
      access_token: "inbound-authority-token-must-not-reach-the-capability",
    },
    budget: {
      wallTimeMs: 7_000,
      maxToolInvocations: 2,
      maxNetworkBytes: 32_000,
      maxInputBytes: 64 * 1024,
      maxOutputBytes: 64 * 1024,
      maxModelTokens: 0,
    },
    signal,
  };
}

test("S3 uses OS namespaces, denies host secrets/network/child processes, and redacts persisted output", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const capture = [];
  const previousSecret = process.env.DARKFINMO_SANDBOX_TEST_SECRET;
  process.env.DARKFINMO_SANDBOX_TEST_SECRET = "host-environment-secret";
  try {
    const execute = createExecutor(capture);
    const firstRequest = request();
    const firstResult = await execute(firstRequest);
    const secondRequest = request();
    secondRequest.record.taskId = "55555555-5555-4555-8555-555555555555";
    secondRequest.record.idempotencyKey = "66666666-6666-4666-8666-666666666666";
    const secondResult = await execute(secondRequest);

    for (const [result, stored] of [[firstResult, capture[0]], [secondResult, capture[1]]]) {
      assert.match(result.deliverableDigest, /^sha256:[a-f0-9]{64}$/);
      assert.deepEqual(result.evidenceRefs, ["evidence://owner/task/sandbox-probe"]);
      assert.equal(result.usage.networkBytes, 0);
      assert.equal(result.usage.modelTokens, 0);
      assert.equal(stored.deliverable.hostFileReadBlocked, true);
      assert.equal(stored.deliverable.outsideWriteDenied, true);
      assert.equal(stored.deliverable.workspaceInitiallyClean, true);
      assert.equal(stored.deliverable.workspaceReadBack, "workspace-ok");
      assert.equal(stored.deliverable.childProcessDenied, true);
      assert.equal(stored.deliverable.hostEnvValue, null);
      assert.equal(stored.deliverable.payloadProbeValue, "[REDACTED]");
      assert.equal(stored.deliverable.authorityProbeValue, "[REDACTED]");
      assert.equal(stored.deliverable.networkReachable, false);
      assert.equal(stored.deliverable.apiKey, "[REDACTED]");
      assert.doesNotMatch(stored.deliverable.message, /ghp_A{20,}/);
      assert.equal(stored.evidence.length, 1);
      assert.equal(stored.evidence[0].kind, "sandbox-probe");
      assert.equal(stored.evidence[0].status, "passed");
      const canonicalArtifact = canonicalJsonForTest({
        deliverable: stored.deliverable,
        evidence: stored.evidence,
        artifacts: stored.artifacts,
      });
      const digest = "sha256:" + createHash("sha256").update(canonicalArtifact).digest("hex");
      assert.equal(result.deliverableDigest, digest);
    }
    assert.equal(capture.length, 2);
    assert.deepEqual(capture[0].budget, firstRequest.budget);
    assert.equal(capture[0].deadlineAt, firstRequest.record.deadlineAt);
    assert.equal(capture[0].executionUsage.toolInvocations, 1);
    assert.equal(capture[0].executionUsage.networkBytes, 0);
    assert.ok(capture[0].executionUsage.inputBytes > 0);
    assert.ok(capture[0].executionUsage.outputBytes > 0);
    assert.deepEqual(capture[0].resourceLimits, {
      perTaskCgroup: true,
      memoryMaxBytes: 256 * 1024 * 1024,
      memorySwapMaxBytes: 0,
      pidsMax: 32,
      cpuQuotaPercent: 100,
    });
  } finally {
    if (previousSecret === undefined) delete process.env.DARKFINMO_SANDBOX_TEST_SECRET;
    else process.env.DARKFINMO_SANDBOX_TEST_SECRET = previousSecret;
  }
});

test("unallowlisted capabilities fail before process execution", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const capture = [];
  const execute = createExecutor(capture);
  const input = request();
  await assert.rejects(
    () => execute({ ...input, record: { ...input.record, capabilityIds: ["general.unknown"] } }),
    error => error?.code === "capability_not_allowlisted",
  );
  assert.equal(capture.length, 0);
});

test("nested shared-writable capability directories fail registry construction", async () => {
  const sandboxRoot = await mkdtemp(join(tmpdir(), "darkfinmo-module-permissions-"));
  try {
    await chmod(sandboxRoot, 0o700);
    const privateRoot = join(sandboxRoot, "modules");
    const sharedDirectory = join(privateRoot, "shared");
    await mkdir(privateRoot, { mode: 0o700 });
    await mkdir(sharedDirectory, { mode: 0o700 });
    await chmod(sharedDirectory, 0o777);
    await writeFile(join(sharedDirectory, "probe.mjs"), "export default async () => ({ deliverable: {}, evidence: [] });", { mode: 0o600 });
    assert.throws(() => createEntityCoreSchedulerOsSandboxExecutor({
      moduleRoot: privateRoot,
      capabilityModules: { "test.sandbox.probe": "shared/probe.mjs" },
      storeDeliverable: async () => ({ evidenceRefs: ["evidence://never"], usage: {} }),
    }), error => error?.code === "invalid_config");
  } finally {
    await rm(sandboxRoot, { recursive: true, force: true });
  }
});

test("expired task deadlines fail before process execution or evidence persistence", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const capture = [];
  const execute = createExecutor(capture);
  const input = request();
  input.record.deadlineAt = new Date(Date.now() - 1_000).toISOString();
  await assert.rejects(() => execute(input), error => error?.code === "task_deadline_expired");
  assert.equal(capture.length, 0);
});

test("the absolute task deadline caps sandbox wall time", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const deadlineRoot = join(root, "deadline-modules");
  await mkdir(deadlineRoot, { mode: 0o700 });
  await writeFile(join(deadlineRoot, "deadline.mjs"), "export default async () => { while (true) {} };", { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: deadlineRoot,
    capabilityModules: { "test.sandbox.probe": "deadline.mjs" },
    limits: { maxWallTimeMs: 8_000 },
  });
  const input = request();
  input.record.deadlineAt = new Date(Date.now() + 2_000).toISOString();
  const startedAt = Date.now();
  await assert.rejects(() => execute(input), error => error?.code === "sandbox_timeout");
  assert.ok(Date.now() - startedAt < 5_000, "execution exceeded the absolute task deadline budget");
  assert.equal(capture.length, 0);
});

test("module path traversal fails during registry construction", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  assert.throws(() => createEntityCoreSchedulerOsSandboxExecutor({
    moduleRoot,
    capabilityModules: { "test.sandbox.probe": "../host-secret.txt" },
    storeDeliverable: async () => ({ evidenceRefs: ["evidence://never"], usage: {} }),
  }), error => error?.code === "invalid_config");
});

test("a non-resolving capability is killed when its task AbortSignal fires", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const hangRoot = join(root, "hang-modules");
  await mkdir(hangRoot, { mode: 0o700 });
  await writeFile(join(hangRoot, "hang.mjs"), "export default async () => { while (true) {} };", { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: hangRoot,
    capabilityModules: { "test.sandbox.probe": "hang.mjs" },
    limits: { maxWallTimeMs: 10_000 },
  });
  const controller = new AbortController();
  const promise = execute(request(controller.signal));
  await new Promise(resolve => setTimeout(resolve, 250));
  controller.abort();
  await assert.rejects(promise, error => error?.code === "sandbox_aborted");
  assert.equal(capture.length, 0);
});

test("oversized stdout is killed and never reaches the evidence writer", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const noisyRoot = join(root, "noisy-modules");
  await mkdir(noisyRoot, { mode: 0o700 });
  await writeFile(join(noisyRoot, "noisy.mjs"), "export default async () => ({ deliverable: { data: 'x'.repeat(1000000) }, evidence: [] });", { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: noisyRoot,
    capabilityModules: { "test.sandbox.probe": "noisy.mjs" },
    limits: { maxOutputBytes: 1_024 },
  });
  await assert.rejects(() => execute(request()), error => error?.code === "sandbox_output_limit");
  assert.equal(capture.length, 0);
});

test("cgroup qualification uses a supported systemd-run scope invocation", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/entity-core-scheduler-os-sandbox.yml", import.meta.url),
    "utf8",
  );
  assert.ok(workflow.includes("sudo systemd-run --scope \\"));
  assert.ok(!workflow.includes("systemd-run --scope --wait --pipe"));
  assert.ok(!workflow.includes("systemd-run --scope --wait"));
  assert.ok(workflow.includes('group="$(cut -d: -f3 /proc/self/cgroup)"'));
});

test("the sandbox refuses to start without a delegated cgroup v2 subtree", async () => {
  const sandboxRoot = await mkdtemp(join(tmpdir(), "darkfinmo-missing-cgroup-"));
  try {
    await chmod(sandboxRoot, 0o700);
    const modules = join(sandboxRoot, "modules");
    await mkdir(modules, { mode: 0o700 });
    await writeFile(join(modules, "probe.mjs"), "export default async () => ({ deliverable: {}, evidence: [] });", { mode: 0o600 });
    assert.throws(() => createEntityCoreSchedulerOsSandboxExecutor({
      moduleRoot: modules,
      capabilityModules: { "test.sandbox.probe": "probe.mjs" },
      storeDeliverable: async () => ({ evidenceRefs: ["evidence://never"], usage: {} }),
    }), error => error?.code === "invalid_config");
  } finally {
    await rm(sandboxRoot, { recursive: true, force: true });
  }
});

test("a per-task cgroup memory limit kills an over-budget capability before evidence commit", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const memoryRoot = join(root, "memory-pressure-modules");
  await mkdir(memoryRoot, { mode: 0o700 });
  await writeFile(join(memoryRoot, "memory.mjs"), "export default async () => { const chunks = []; while (true) chunks.push(Buffer.alloc(4 * 1024 * 1024, 1)); };", { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: memoryRoot,
    capabilityModules: { "test.sandbox.probe": "memory.mjs" },
    limits: { maxMemoryMb: 128, heapMb: 64 },
  });
  const input = request(AbortSignal.timeout(7_000));
  await assert.rejects(() => execute(input), error => error?.code === "sandbox_memory_limit");
  assert.equal(capture.length, 0, "memory-killed work must never reach the evidence writer");
});

test("seccomp BPF is architecture-checked and uses whole sock_filter instructions", () => {
  const program = createEntityCoreSchedulerOsSeccompProgram();
  assert.ok(Buffer.isBuffer(program));
  assert.ok(program.length >= 8 * 12);
  assert.equal(program.length % 8, 0);
  assert.throws(() => createEntityCoreSchedulerOsSeccompProgram("ia32"), error => error?.code === "sandbox_unavailable");
});

test("Bubblewrap seccomp blocks process creation and ptrace while preserving basic file/process output", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const filterPath = join(root, "seccomp-filter.bpf");
  await writeFile(filterPath, createEntityCoreSchedulerOsSeccompProgram(), { mode: 0o600 });
  const filterFd = openSync(filterPath, "r");
  let result;
  try {
    result = spawnSync("bwrap", [
      "--die-with-parent", "--new-session",
      "--unshare-user", "--unshare-pid", "--unshare-net",
      "--cap-drop", "ALL",
      "--ro-bind", "/usr", "/usr",
      "--ro-bind", "/bin", "/bin",
      "--ro-bind", "/lib", "/lib",
      "--ro-bind", "/lib64", "/lib64",
      "--dev", "/dev",
      "--proc", "/proc",
      "--dir", "/runtime",
      "--ro-bind", seccompProbeBinary, "/runtime/seccomp-probe",
      "--seccomp", "3",
      "--", "/runtime/seccomp-probe",
    ], { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "pipe", filterFd] });
  } finally {
    closeSync(filterFd);
  }
  assert.ifError(result.error);
  assert.equal(result.status, 0, (result.stderr || "") + (result.signal || ""));
  assert.equal(result.stdout, "seccomp-ok\n");
});

test("bounded text artifacts are normalized, redacted, hashed and atomically bound to the deliverable digest", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const artifactRoot = join(root, "artifact-modules");
  await mkdir(artifactRoot, { mode: 0o700 });
  const jsonContent = JSON.stringify({ api_key: "hidden-value", count: 2 });
  const secret = "Bearer ghp_" + "A".repeat(32);
  const moduleSource = [
    "export default async () => ({",
    "  deliverable: { status: 'ready' },",
    "  evidence: [{ kind: 'summary' }],",
    "  artifacts: [",
    "    { name: 'summary.md', mediaType: 'text/markdown', content: " + JSON.stringify("# Result\r\n" + secret) + " },",
    "    { name: 'metrics.csv', mediaType: 'text/csv', content: " + JSON.stringify("metric,value\r\nrevenue,42") + " },",
    "    { name: 'manifest.json', mediaType: 'application/json', content: " + JSON.stringify(jsonContent) + " },",
    "  ],",
    "});",
  ].join("\n");
  await writeFile(join(artifactRoot, "artifact.mjs"), moduleSource, { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: artifactRoot,
    capabilityModules: { "test.sandbox.probe": "artifact.mjs" },
  });
  const result = await execute(request());
  const stored = capture[0];
  assert.equal(stored.artifacts.length, 3);
  assert.equal(stored.artifacts[0].content, "# Result\n[REDACTED]");
  assert.equal(stored.artifacts[0].mediaType, "text/markdown");
  assert.equal(stored.artifacts[1].content, "metric,value\nrevenue,42");
  assert.equal(stored.artifacts[2].content, JSON.stringify({ api_key: "[REDACTED]", count: 2 }));
  for (const artifact of stored.artifacts) {
    const bytes = Buffer.from(artifact.content, "utf8");
    assert.equal(artifact.bytes, bytes.length);
    assert.equal(artifact.sha256, "sha256:" + createHash("sha256").update(bytes).digest("hex"));
  }
  assert.deepEqual(result.artifactRefs, stored.artifacts.map(item => "artifact://owner/task/" + item.name));
  const expected = canonicalJsonForTest({
    deliverable: { status: "ready" },
    evidence: [{ kind: "summary" }],
    artifacts: stored.artifacts,
  });
  assert.equal(result.deliverableDigest, "sha256:" + createHash("sha256").update(expected).digest("hex"));
});
test("artifact export fails closed on paths, binary types, malformed JSON, oversized content and missing durable refs", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const invalidCases = [
    { name: '../escape.txt', mediaType: 'text/plain', content: 'no path' },
    { name: 'payload.pdf', mediaType: 'application/pdf', content: 'no binary' },
    { name: 'broken.json', mediaType: 'application/json', content: '{not-json' },
    { name: 'large.txt', mediaType: 'text/plain', content: 'x'.repeat(128 * 1024 + 1) },
    { name: 'extra.txt', mediaType: 'text/plain', content: 'x', path: '/etc/passwd' },
  ];
  for (const invalid of invalidCases) {
    const invalidRoot = join(root, 'invalid-artifact-' + invalid.name.replace(/[^A-Za-z0-9]/g, '_'));
    await mkdir(invalidRoot, { mode: 0o700 });
    await writeFile(join(invalidRoot, 'invalid.mjs'), 'export default async () => ({ deliverable: {}, artifacts: [' + JSON.stringify(invalid) + '] });', { mode: 0o600 });
    const capture = [];
    const execute = createExecutor(capture, {
      moduleRoot: invalidRoot,
      capabilityModules: { 'test.sandbox.probe': 'invalid.mjs' },
      ...(invalid.name === 'large.txt' ? { limits: { maxOutputBytes: 256 * 1024 } } : {}),
    });
    const input = request();
    if (invalid.name === 'large.txt') input.budget.maxOutputBytes = 256 * 1024;
    await assert.rejects(() => execute(input), error => error?.code === 'invalid_output');
    assert.equal(capture.length, 0, 'invalid artifact metadata must not reach the evidence writer');
  }

  const missingRefRoot = join(root, 'missing-artifact-receipt');
  await mkdir(missingRefRoot, { mode: 0o700 });
  await writeFile(join(missingRefRoot, 'missing.mjs'),
    "export default async () => ({ deliverable: {}, artifacts: [{ name: 'output.txt', mediaType: 'text/plain', content: 'durable' }] });",
    { mode: 0o600 });
  const missingReceiptCapture = [];
  const missingReceiptExecutor = createExecutor(missingReceiptCapture, {
    moduleRoot: missingRefRoot,
    capabilityModules: { 'test.sandbox.probe': 'missing.mjs' },
    storeDeliverable: async stored => {
      missingReceiptCapture.push(stored);
      return {
        evidenceRefs: ['evidence://owner/task/missing-artifact-reference'],
        usage: { toolInvocations: 0, networkBytes: 0, inputBytes: 0, outputBytes: 0, modelTokens: 0 },
      };
    },
  });
  await assert.rejects(() => missingReceiptExecutor(request()), error => error?.code === 'artifact_persist_failed');
  assert.equal(missingReceiptCapture[0].artifacts.length, 1);

  for (const receipt of [
    { name: 'output.txt', ref: 'artifact://bad-digest', bytes: 7, sha256: 'sha256:' + '0'.repeat(64) },
    { name: 'wrong.txt', ref: 'artifact://bad-name', bytes: 7, sha256: 'sha256:' + '1'.repeat(64) },
    { name: 'output.txt', ref: 'artifact://bad-size', bytes: 8, sha256: 'sha256:' + '2'.repeat(64) },
  ]) {
    const badReceiptExecutor = createExecutor([], {
      moduleRoot: missingRefRoot,
      capabilityModules: { 'test.sandbox.probe': 'missing.mjs' },
      storeDeliverable: async () => ({
        evidenceRefs: ['evidence://owner/task/bad-artifact-receipt'],
        artifactReceipts: [receipt],
        usage: { toolInvocations: 0, networkBytes: 0, inputBytes: 0, outputBytes: 0, modelTokens: 0 },
      }),
    });
    await assert.rejects(() => badReceiptExecutor(request()), error => error?.code === 'artifact_persist_failed');
  }
});

test("the per-task PID cgroup limit rejects excess Node worker threads", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const pidRoot = join(root, "pid-pressure-modules");
  await mkdir(pidRoot, { mode: 0o700 });
  const moduleSource = [
    "import { Worker } from 'node:worker_threads';",
    "export default async function execute() {",
    "const workers = [];",
    "let rejected = false;",
    "let rejectionCode = null;",
    "try {",
    "  for (let index = 0; index < 24; index += 1) {",
    "    const worker = new Worker('Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)', { eval: true });",
    "    workers.push(worker);",
    "    await new Promise((resolve, reject) => { worker.once('online', resolve); worker.once('error', reject); });",
    "  }",
    "} catch (error) { rejected = true; rejectionCode = error?.code ?? 'worker_start_failed'; }",
    "await Promise.all(workers.map(worker => worker.terminate().catch(() => undefined)));",
    "return { deliverable: { workerCount: workers.length, pidLimitRejected: rejected, rejectionCode }, evidence: [] };",
    "}",
  ].join("\n");
  await writeFile(join(pidRoot, "pid.mjs"), moduleSource, { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: pidRoot,
    capabilityModules: { "test.sandbox.probe": "pid.mjs" },
    limits: { maxProcesses: 8, maxMemoryMb: 256 },
  });
  const result = await execute(request());
  assert.equal(capture[0].resourceLimits.pidsMax, 8);
  assert.equal(capture[0].deliverable.pidLimitRejected, true, "worker creation must stop at the kernel PID limit");
  assert.ok(capture[0].deliverable.workerCount < 24);
  assert.ok(["EAGAIN", "ERR_WORKER_INIT_FAILED", "worker_start_failed"].includes(capture[0].deliverable.rejectionCode));
  assert.equal(result.usage.toolInvocations, 1);
});

test("the per-task CPU quota throttles sustained CPU work below unrestricted execution", async t => {
  if (!canRunSandbox) return t.skip(skipReason);
  const cpuRoot = join(root, "cpu-pressure-modules");
  await mkdir(cpuRoot, { mode: 0o700 });
  const moduleSource = [
    "import { performance } from 'node:perf_hooks';",
    "export default async function execute() {",
    "const cpuStart = process.cpuUsage();",
    "const startedAt = performance.now();",
    "const until = startedAt + 1500;",
    "let value = 0;",
    "while (performance.now() < until) value = (value + Math.sqrt(value + 1)) % 1000003;",
    "const elapsedMs = performance.now() - startedAt;",
    "const cpu = process.cpuUsage(cpuStart);",
    "const cpuMs = (cpu.user + cpu.system) / 1000;",
    "return { deliverable: { elapsedMs, cpuMs, cpuRatio: cpuMs / elapsedMs, value }, evidence: [] };",
    "}",
  ].join("\n");
  await writeFile(join(cpuRoot, "cpu.mjs"), moduleSource, { mode: 0o600 });
  const capture = [];
  const execute = createExecutor(capture, {
    moduleRoot: cpuRoot,
    capabilityModules: { "test.sandbox.probe": "cpu.mjs" },
    limits: { cpuQuotaPercent: 10, maxWallTimeMs: 7_000 },
  });
  const result = await execute(request(AbortSignal.timeout(7_000)));
  const measurement = capture[0].deliverable;
  assert.equal(capture[0].resourceLimits.cpuQuotaPercent, 10);
  assert.ok(measurement.elapsedMs >= 1_400, "the CPU workload did not run for the expected wall-clock interval");
  assert.ok(measurement.cpuMs > 0, "the workload must consume measurable CPU time");
  assert.ok(measurement.cpuRatio < 0.45, "kernel CPU quota did not throttle the task below unrestricted execution");
  assert.equal(result.usage.toolInvocations, 1);
});
