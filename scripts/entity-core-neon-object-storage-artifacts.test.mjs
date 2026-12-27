import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createEntityCoreNeonObjectStorageArtifactStore,
  EntityCoreNeonObjectStorageError,
} from "../src/entity-core-neon-object-storage-artifacts.mjs";

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TASK = "22222222-2222-4222-8222-222222222222";
const DIGEST = "sha256:" + "a".repeat(64);
const BUCKET = "darkfinmo-artifacts";

function sha256(bytes) {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function artifact(name, mediaType, content) {
  const bytes = Buffer.from(content, "utf8");
  return { name, mediaType, content, bytes: bytes.length, sha256: sha256(bytes) };
}

function makeHarness(options = {}) {
  const objects = new Map();
  const calls = [];
  let putCount = 0;
  let getCount = 0;
  const streamMetrics = {
    chunksRead: 0,
    transformCalls: 0,
    stalledReadStarted: false,
    asyncIteratorReturnCalls: 0,
    asyncIteratorDestroyCalls: 0,
    webStreamCancelCalls: 0,
    webStreamReleaseCalls: 0,
  };

  class PutObjectCommand {
    constructor(input) { this.input = input; }
  }
  class GetObjectCommand {
    constructor(input) { this.input = input; }
  }
  const client = {
    async send(command, sendOptions) {
      calls.push({ command, sendOptions });
      if (sendOptions?.abortSignal?.aborted) {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      }
      if (command instanceof PutObjectCommand) {
        putCount += 1;
        if (options.failPutAt === putCount) throw new Error("synthetic put failure");
        const value = command.input;
        const bytes = Buffer.from(value.Body);
        objects.set(value.Key, {
          bytes,
          ContentLength: value.ContentLength,
          ContentType: value.ContentType,
          Metadata: { ...value.Metadata },
        });
        return { ETag: '"synthetic-etag"' };
      }
      if (command instanceof GetObjectCommand) {
        getCount += 1;
        const stored = objects.get(command.input.Key);
        if (!stored) {
          const error = new Error("not found");
          error.name = "NoSuchKey";
          throw error;
        }
        const result = {
          Body: Buffer.from(stored.bytes),
          ContentLength: stored.ContentLength,
          ContentType: stored.ContentType,
          Metadata: { ...stored.Metadata },
        };
        if (options.corruptContentTypeAt === getCount) result.ContentType = "application/octet-stream";
        if (options.stalledAsyncIteratorAt === getCount) {
          result.Body = {
            [Symbol.asyncIterator]() {
              return {
                next() {
                  streamMetrics.stalledReadStarted = true;
                  return new Promise(() => {});
                },
                return() {
                  streamMetrics.asyncIteratorReturnCalls += 1;
                  return Promise.resolve({ done: true });
                },
              };
            },
            destroy() { streamMetrics.asyncIteratorDestroyCalls += 1; },
          };
        }
        if (options.stalledWebStreamAt === getCount) {
          result.Body = {
            getReader() {
              return {
                read() {
                  streamMetrics.stalledReadStarted = true;
                  return new Promise(() => {});
                },
                cancel() {
                  streamMetrics.webStreamCancelCalls += 1;
                  return Promise.resolve();
                },
                releaseLock() { streamMetrics.webStreamReleaseCalls += 1; },
              };
            },
          };
        }
        if (options.oversizedWebStreamAt === getCount) {
          result.Body = {
            getReader() {
              return {
                read() {
                  return Promise.resolve({ done: false, value: new Uint8Array(256 * 1024) });
                },
                cancel() {
                  streamMetrics.webStreamCancelCalls += 1;
                  return Promise.resolve();
                },
                releaseLock() { streamMetrics.webStreamReleaseCalls += 1; },
              };
            },
          };
        }
        if (options.oversizedStreamAt === getCount) {
          result.Body = {
            async *[Symbol.asyncIterator]() {
              streamMetrics.chunksRead += 1;
              yield Buffer.alloc(256 * 1024, 0x61);
              streamMetrics.chunksRead += 1;
              yield Buffer.from("this second chunk must not be consumed");
            },
            async transformToByteArray() {
              streamMetrics.transformCalls += 1;
              return Buffer.alloc(256 * 1024, 0x61);
            },
          };
        }
        if (options.corruptGetAt === getCount) result.Body[0] ^= 0x01;
        return result;
      }
      throw new Error("Unknown command");
    },
  };

  return {
    objects,
    calls,
    client,
    PutObjectCommand,
    GetObjectCommand,
    streamMetrics,
    store: createEntityCoreNeonObjectStorageArtifactStore({
      client,
      bucket: BUCKET,
      bucketAccessLevel: "private",
      PutObjectCommand,
      GetObjectCommand,
    }),
  };
}

const sampleArtifacts = () => [
  artifact("summary.md", "text/markdown", "# Evidence\nVerified output."),
  artifact("metrics.csv", "text/csv", "metric,value\nrevenue,42"),
];


test("rejects a bucket not explicitly declared private", () => {
  const h = makeHarness();
  assert.throws(
    () => createEntityCoreNeonObjectStorageArtifactStore({
      client: h.client,
      bucket: BUCKET,
      bucketAccessLevel: "public_read",
      PutObjectCommand: h.PutObjectCommand,
      GetObjectCommand: h.GetObjectCommand,
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "invalid_configuration",
  );
  assert.equal(h.calls.length, 0);
});

test("writes deterministic owner/task-scoped objects, readback-verifies bytes and commits a manifest last", async () => {
  const h = makeHarness();
  const artifacts = sampleArtifacts();
  const result = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts,
  });

  assert.equal(result.artifactReceipts.length, 2);
  assert.match(result.manifestRef, /^neon-s3:\/\/darkfinmo-artifacts\/entity-core\/v1\/owners\//);
  assert.match(result.manifestSha256, /^sha256:[a-f0-9]{64}$/);
  assert.ok(result.manifestRef.endsWith(
    "/manifests/" + result.manifestSha256.slice("sha256:".length) + ".json",
  ), "manifest key is content-addressed by the exact manifest bytes");
  assert.equal(h.objects.size, 3, "two artifacts and one final manifest are stored");
  assert.equal(h.calls.filter(call => call.command instanceof h.PutObjectCommand).length, 3);
  assert.equal(h.calls.filter(call => call.command instanceof h.GetObjectCommand).length, 3);

  for (let index = 0; index < artifacts.length; index += 1) {
    const receipt = result.artifactReceipts[index];
    assert.equal(receipt.name, artifacts[index].name);
    assert.equal(receipt.bytes, artifacts[index].bytes);
    assert.equal(receipt.sha256, artifacts[index].sha256);
    assert.match(receipt.ref, /^neon-s3:\/\/darkfinmo-artifacts\//);
    const nameHash = createHash("sha256").update(receipt.name, "utf8").digest("hex");
    assert.ok(receipt.ref.includes(
      "/artifacts/" + receipt.sha256.slice("sha256:".length) + "/" + nameHash + "/" + receipt.name,
    ), "artifact key is content-addressed by bytes and includes the hashed safe name");
    assert.ok(!receipt.ref.includes(OWNER_A), "raw owner ID must not appear in object references");
    const read = await h.store.readArtifact({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      name: receipt.name,
      expectedSha256: receipt.sha256,
      expectedBytes: receipt.bytes,
    });
    assert.equal(read.content, artifacts[index].content);
    assert.equal(read.sha256, artifacts[index].sha256);
    assert.equal(read.bytes, artifacts[index].bytes);
    assert.equal(read.ref, receipt.ref);
  }
});

test("same owner/task/digest and artifact content produce idempotent refs", async () => {
  const h = makeHarness();
  const request = {
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: sampleArtifacts(),
  };
  const first = await h.store.writeArtifacts(request);
  const second = await h.store.writeArtifacts(request);
  assert.deepEqual(second.artifactReceipts, first.artifactReceipts);
  assert.equal(second.manifestRef, first.manifestRef);
  assert.equal(h.objects.size, 3);
});

test("different owners are isolated even for the same task and digest", async () => {
  const h = makeHarness();
  const artifacts = sampleArtifacts().slice(0, 1);
  const first = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts,
  });
  const second = await h.store.writeArtifacts({
    ownerId: OWNER_B,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts,
  });
  assert.notEqual(first.artifactReceipts[0].ref, second.artifactReceipts[0].ref);
  assert.notEqual(first.manifestRef, second.manifestRef);
  assert.equal(h.objects.size, 4);
});

test("empty artifact sets require no object storage requests", async () => {
  const h = makeHarness();
  const result = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [],
  });
  assert.deepEqual(result, {
    manifestRef: null,
    manifestSha256: null,
    artifactReceipts: [],
  });
  assert.equal(h.calls.length, 0);
});

test("rejects malformed identity, path names, digest and inconsistent byte lengths before I/O", async () => {
  const h = makeHarness();
  const valid = sampleArtifacts()[0];
  const invalidRequests = [
    { ownerId: "../" + OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [valid] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: "not-a-digest", artifacts: [valid] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [{ ...valid, name: "../secret.md" }] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [{ ...valid, bytes: valid.bytes + 1 }] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [{ ...valid, sha256: DIGEST }] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [valid, { ...valid, content: "different", bytes: 9, sha256: sha256(Buffer.from("different")) }] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [artifact("bad.txt", "text/plain", "\uD800")] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [artifact("bad.json", "application/json", "{not-json")] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: [artifact("oversized.md", "text/markdown", "x".repeat(2 * 1024 * 1024))] },
    { ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, artifacts: new Array(11).fill(valid) },
  ];
  for (const request of invalidRequests) {
    await assert.rejects(
      () => h.store.writeArtifacts(request),
      error => error instanceof EntityCoreNeonObjectStorageError && error.code === "invalid_request",
    );
  }
  assert.equal(h.calls.length, 0);
});

test("rejects oversized multibyte UTF-8 artifact text before Buffer allocation", async () => {
  const h = makeHarness();
  const content = "\\u0800".repeat(Math.floor((128 * 1024) / 3) + 1);
  assert.ok(content.length < 128 * 1024,
    "the regression input must pass the UTF-16 code-unit early bound");
  const byteLength = Buffer.byteLength(content, "utf8");
  assert.ok(byteLength > 128 * 1024,
    "the encoded UTF-8 text must exceed the 128 KiB artifact ceiling");

  const request = {
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [{
      name: "oversized-multibyte.md",
      mediaType: "text/markdown",
      content,
      bytes: byteLength,
      sha256: "sha256:" + "0".repeat(64),
    }],
  };

  const originalBufferFrom = Buffer.from;
  let oversizedBufferAllocationAttempted = false;
  Buffer.from = function (value, ...args) {
    if (value === content) {
      oversizedBufferAllocationAttempted = true;
      throw new Error("oversized artifact Buffer allocation must not occur");
    }
    return originalBufferFrom.call(Buffer, value, ...args);
  };
  try {
    await assert.rejects(
      () => h.store.writeArtifacts(request),
      error => error instanceof EntityCoreNeonObjectStorageError && error.code === "invalid_request",
    );
    assert.equal(oversizedBufferAllocationAttempted, false,
      "the UTF-8 byte-length guard must reject before Buffer.from allocates the content");
  } finally {
    Buffer.from = originalBufferFrom;
  }
  assert.equal(h.calls.length, 0, "oversized multibyte content must be rejected before storage I/O");
});

test("fails closed on readback corruption and leaves any unreferenced object for ledger reconciliation", async () => {
  const h = makeHarness({ corruptGetAt: 1 });
  await assert.rejects(
    () => h.store.writeArtifacts({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      artifacts: sampleArtifacts(),
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_integrity_failed",
  );
  assert.equal(h.objects.size, 1);
  assert.equal(h.calls.some(call => call.command.constructor.name === "DeleteObjectCommand"), false);
});

test("fails closed when object storage changes the artifact media type on readback", async () => {
  const h = makeHarness({ corruptContentTypeAt: 1 });
  await assert.rejects(
    () => h.store.writeArtifacts({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      artifacts: [sampleArtifacts()[0]],
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_integrity_failed",
  );
  assert.equal(h.objects.size, 1, "the uncommitted object remains for ledger-based reconciliation");
});

test("cancels a stalled async-iterator body read immediately when the task aborts", async () => {
  const h = makeHarness({ stalledAsyncIteratorAt: 1 });
  const controller = new AbortController();
  const operation = h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [sampleArtifacts()[0]],
    signal: controller.signal,
  });

  for (let attempt = 0; attempt < 10 && !h.streamMetrics.stalledReadStarted; attempt += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(h.streamMetrics.stalledReadStarted, true, "the body read is pending before cancellation");
  controller.abort(new Error("owner cancelled task"));
  await assert.rejects(
    operation,
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "aborted",
  );
  assert.equal(h.streamMetrics.asyncIteratorReturnCalls, 1);
  assert.equal(h.streamMetrics.asyncIteratorDestroyCalls, 1);
});

test("cancels a stalled Web Stream reader immediately when the task aborts", async () => {
  const h = makeHarness({ stalledWebStreamAt: 1 });
  const controller = new AbortController();
  const operation = h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [sampleArtifacts()[0]],
    signal: controller.signal,
  });

  for (let attempt = 0; attempt < 10 && !h.streamMetrics.stalledReadStarted; attempt += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(h.streamMetrics.stalledReadStarted, true, "the reader read is pending before cancellation");
  controller.abort(new Error("owner cancelled task"));
  await assert.rejects(
    operation,
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "aborted",
  );
  assert.equal(h.streamMetrics.webStreamCancelCalls, 1);
  assert.equal(h.streamMetrics.webStreamReleaseCalls, 1);
});

test("bounds async-iterator chunks before copying and stops before consuming additional chunks", async () => {
  const h = makeHarness({ oversizedStreamAt: 1 });
  await assert.rejects(
    () => h.store.writeArtifacts({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      artifacts: [sampleArtifacts()[0]],
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_read_failed",
  );
  assert.equal(h.streamMetrics.chunksRead, 1, "the reader stops at the first oversized chunk");
  assert.equal(h.streamMetrics.transformCalls, 0, "the unbounded whole-body transform helper is never used");
  assert.equal(h.objects.size, 1, "the uncommitted object remains for ledger-based reconciliation");
});

test("bounds Web Stream chunks before copying and cancels an oversized reader", async () => {
  const h = makeHarness({ oversizedWebStreamAt: 1 });
  await assert.rejects(
    () => h.store.writeArtifacts({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      artifacts: [sampleArtifacts()[0]],
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_read_failed",
  );
  assert.equal(h.streamMetrics.webStreamCancelCalls, 1);
  assert.equal(h.streamMetrics.webStreamReleaseCalls, 1);
  assert.equal(h.objects.size, 1, "the uncommitted object remains for ledger-based reconciliation");
});

test("a failed retry never deletes objects referenced by an earlier successful write", async () => {
  const h = makeHarness({ failPutAt: 4 });
  const request = {
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [sampleArtifacts()[0]],
  };
  const first = await h.store.writeArtifacts(request);
  await assert.rejects(
    () => h.store.writeArtifacts(request),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_write_failed",
  );

  assert.equal(h.objects.size, 2, "the artifact and manifest from the earlier success remain stored");
  const key = first.artifactReceipts[0].ref.replace("neon-s3://" + BUCKET + "/", "");
  assert.equal(h.objects.has(key), true);
  const read = await h.store.readArtifact({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    name: first.artifactReceipts[0].name,
    expectedSha256: first.artifactReceipts[0].sha256,
    expectedBytes: first.artifactReceipts[0].bytes,
  });
  assert.equal(read.content, request.artifacts[0].content);
  assert.equal(h.objects.has(first.manifestRef.replace("neon-s3://" + BUCKET + "/", "")), true);
});

test("different artifact bytes under the same claimed deliverable digest never overwrite an earlier object", async () => {
  const h = makeHarness();
  const first = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [artifact("summary.md", "text/markdown", "first version")],
  });
  const second = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [artifact("summary.md", "text/markdown", "second version")],
  });

  assert.notEqual(first.artifactReceipts[0].ref, second.artifactReceipts[0].ref);
  assert.notEqual(first.manifestRef, second.manifestRef);
  const firstRead = await h.store.readArtifact({
    ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, name: "summary.md",
    expectedSha256: first.artifactReceipts[0].sha256, expectedBytes: first.artifactReceipts[0].bytes,
  });
  const secondRead = await h.store.readArtifact({
    ownerId: OWNER_A, taskId: TASK, deliverableDigest: DIGEST, name: "summary.md",
    expectedSha256: second.artifactReceipts[0].sha256, expectedBytes: second.artifactReceipts[0].bytes,
  });
  assert.equal(firstRead.content, "first version");
  assert.equal(secondRead.content, "second version");
});

test("readArtifact rejects a wrong owner instead of returning another owner's object", async () => {
  const h = makeHarness();
  await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [sampleArtifacts()[0]],
  });
  await assert.rejects(
    () => h.store.readArtifact({
      ownerId: OWNER_B,
      taskId: TASK,
      deliverableDigest: DIGEST,
      name: "summary.md",
      expectedSha256: sampleArtifacts()[0].sha256,
      expectedBytes: sampleArtifacts()[0].bytes,
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_read_failed",
  );
});


test("readArtifact compares returned bytes with the committed database receipt", async () => {
  const h = makeHarness();
  const artifactToStore = sampleArtifacts()[0];
  const stored = await h.store.writeArtifacts({
    ownerId: OWNER_A,
    taskId: TASK,
    deliverableDigest: DIGEST,
    artifacts: [artifactToStore],
  });
  const objectKey = stored.artifactReceipts[0].ref.replace("neon-s3://" + BUCKET + "/", "");
  const object = h.objects.get(objectKey);
  object.bytes = Buffer.from("tampered");
  object.ContentLength = object.bytes.length;
  object.Metadata.sha256 = sha256(object.bytes).slice("sha256:".length);
  await assert.rejects(
    () => h.store.readArtifact({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      name: artifactToStore.name,
      expectedSha256: stored.artifactReceipts[0].sha256,
      expectedBytes: stored.artifactReceipts[0].bytes,
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "storage_integrity_failed",
  );
});

test("cancellation is checked before the first storage request", async () => {
  const h = makeHarness();
  const controller = new AbortController();
  controller.abort("owner cancelled");
  await assert.rejects(
    () => h.store.writeArtifacts({
      ownerId: OWNER_A,
      taskId: TASK,
      deliverableDigest: DIGEST,
      artifacts: [sampleArtifacts()[0]],
      signal: controller.signal,
    }),
    error => error instanceof EntityCoreNeonObjectStorageError && error.code === "aborted",
  );
  assert.equal(h.calls.length, 0);
});
