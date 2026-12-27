/**
 * Owner-scoped artifact storage for Neon Object Storage (S3-compatible).
 *
 * The module accepts an injected AWS SDK v3-compatible client and command
 * constructors. It never reads credentials from browser input, environment
 * variables, or task payloads. It writes deterministic owner/task/digest-addressed artifacts, reads
 * every object back, verifies the
 * exact UTF-8 bytes and SHA-256, then writes a manifest last.
 *
 * This module is not a database transaction. Its caller must commit the
 * returned refs and deliverable digest in the same PostgreSQL transaction.
 * Uncommitted objects are not discoverable through the application unless a
 * database record authorizes them. A caller must enforce that authorization
 * before calling readArtifact.
 */
import { createHash } from "node:crypto";

const MAX_ARTIFACT_COUNT = 10;
const MAX_ARTIFACT_BYTES = 128 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024;
const MEDIA_EXTENSIONS = Object.freeze({
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
});
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const NAME_PATTERN = /^([A-Za-z0-9][A-Za-z0-9._-]{0,79})\.(txt|md|csv|json)$/;
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

export class EntityCoreNeonObjectStorageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreNeonObjectStorageError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreNeonObjectStorageError(code, message);
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requirePlainObject(value, label) {
  if (!isPlainObject(value)) fail("invalid_request", label + " must be a plain object.");
  return value;
}

function requireUuid(value, label) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    fail("invalid_request", label + " must be a canonical UUID.");
  }
  return value;
}

function requireDigest(value, label) {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value)) {
    fail("invalid_request", label + " must be a canonical SHA-256 digest.");
  }
  return value;
}

function requireName(value) {
  if (typeof value !== "string" || value.length > 96) {
    fail("invalid_request", "Artifact names must be bounded file names.");
  }
  const match = value.match(NAME_PATTERN);
  if (!match || match[1].includes("..")) {
    fail("invalid_request", "Artifact names must be simple .txt, .md, .csv or .json file names.");
  }
  return value;
}

function digestBytes(bytes) {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function hashHex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function normalizePrefix(value) {
  const prefix = value ?? "entity-core/v1";
  if (typeof prefix !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,95}$/.test(prefix)
    || prefix.includes("..") || prefix.startsWith("/") || prefix.endsWith("/")) {
    fail("invalid_configuration", "Object key prefix is invalid.");
  }
  return prefix;
}

function assertNotAborted(signal) {
  if (signal?.aborted) {
    const error = new EntityCoreNeonObjectStorageError("aborted", "Artifact storage operation was cancelled.");
    error.cause = signal.reason;
    throw error;
  }
}

function artifactBytes(artifact, index) {
  requirePlainObject(artifact, "Artifact " + (index + 1));
  const expectedKeys = ["bytes", "content", "mediaType", "name", "sha256"];
  if (Object.keys(artifact).sort().join(",") !== expectedKeys.join(",")) {
    fail("invalid_request", "Artifact " + (index + 1) + " has an invalid shape.");
  }
  const name = requireName(artifact.name);
  const extension = MEDIA_EXTENSIONS[artifact.mediaType];
  if (!extension || !name.endsWith("." + extension)) {
    fail("invalid_request", "Artifact media type does not match its file extension.");
  }
  if (typeof artifact.content !== "string") {
    fail("invalid_request", "Artifact content must be UTF-8 text.");
  }
  // UTF-8 byte length is never smaller than JavaScript UTF-16 code-unit length.
  // Reject oversized strings before scanning every code unit or allocating a Buffer.
  if (artifact.content.length > MAX_ARTIFACT_BYTES) {
    fail("invalid_request", "Artifact byte length is invalid or exceeds 128 KiB.");
  }
  // Code-unit length is only a lower bound: multibyte UTF-8 text can exceed
  // the byte ceiling while remaining below the code-unit ceiling. byteLength
  // computes the encoded size without allocating the Buffer used for storage.
  const contentByteLength = Buffer.byteLength(artifact.content, "utf8");
  if (contentByteLength > MAX_ARTIFACT_BYTES) {
    fail("invalid_request", "Artifact byte length is invalid or exceeds 128 KiB.");
  }
  for (let index = 0; index < artifact.content.length; index += 1) {
    const code = artifact.content.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = artifact.content.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        fail("invalid_request", "Artifact content contains an unpaired UTF-16 surrogate.");
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      fail("invalid_request", "Artifact content contains an unpaired UTF-16 surrogate.");
    }
  }
  if (artifact.mediaType === "application/json") {
    try {
      JSON.parse(artifact.content);
    } catch {
      fail("invalid_request", "JSON artifacts must contain valid JSON text.");
    }
  }
  const bytes = Buffer.from(artifact.content, "utf8");
  if (bytes.length > MAX_ARTIFACT_BYTES || artifact.bytes !== bytes.length) {
    fail("invalid_request", "Artifact byte length is invalid or exceeds 128 KiB.");
  }
  if (artifact.sha256 !== digestBytes(bytes)) {
    fail("invalid_request", "Artifact SHA-256 does not match its exact UTF-8 bytes.");
  }
  return Object.freeze({
    name,
    mediaType: artifact.mediaType,
    bytes,
    byteLength: bytes.length,
    sha256: artifact.sha256,
  });
}

function objectKeys({ prefix, ownerHash, taskId, digestHex, name, artifactSha256, manifestSha256 }) {
  const root = prefix + "/owners/" + ownerHash + "/tasks/" + taskId + "/" + digestHex;
  const keys = { root };

  if (artifactSha256 !== undefined || name !== undefined) {
    if (typeof artifactSha256 !== "string" || typeof name !== "string") {
      fail("invalid_configuration", "Artifact object keys require both the content digest and artifact name.");
    }
    keys.artifact = root + "/artifacts/" + artifactSha256 + "/" + hashHex(name) + "/" + name;
  }

  if (manifestSha256 !== undefined) {
    if (typeof manifestSha256 !== "string") {
      fail("invalid_configuration", "Manifest object keys require the manifest content digest.");
    }
    keys.manifest = root + "/manifests/" + manifestSha256 + ".json";
  }

  return Object.freeze(keys);
}

function objectRef(bucket, key) {
  return "neon-s3://" + bucket + "/" + key;
}

function createStorageAbortError(signal) {
  const error = new EntityCoreNeonObjectStorageError("aborted", "Artifact storage operation was cancelled.");
  error.cause = signal?.reason;
  return error;
}

function boundedBodyChunk(value, remainingBytes) {
  let byteLength;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    byteLength = value.byteLength;
  } else if (typeof value === "string") {
    byteLength = Buffer.byteLength(value, "utf8");
  } else {
    fail("storage_read_failed", "Object storage returned an unsupported streamed chunk type.");
  }
  if (!Number.isSafeInteger(remainingBytes) || remainingBytes < 0 || byteLength > remainingBytes) {
    fail("storage_read_failed", "Stored artifact exceeded its declared size limit.");
  }
  return Buffer.from(value);
}

function abortableBodyRead(read, signal, cancel) {
  if (!signal) return Promise.resolve(read);
  if (signal.aborted) {
    try { cancel?.(); } catch {}
    return Promise.reject(createStorageAbortError(signal));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      callback(value);
    };
    const onAbort = () => {
      try { cancel?.(); } catch {}
      finish(reject, createStorageAbortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(read).then(
      value => {
        if (signal.aborted) finish(reject, createStorageAbortError(signal));
        else finish(resolve, value);
      },
      error => finish(reject, error),
    );
  });
}

async function bodyToBuffer(body, maxBytes, signal) {
  assertNotAborted(signal);
  if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
    if (body.byteLength > maxBytes) fail("storage_read_failed", "Stored artifact exceeded its declared size limit.");
    return Buffer.from(body);
  }
  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    const chunks = [];
    let total = 0;
    let cancelStarted = false;
    const cancel = (reason = signal?.reason) => {
      if (cancelStarted) return;
      cancelStarted = true;
      try {
        const pending = reader.cancel(reason);
        if (pending && typeof pending.catch === "function") pending.catch(() => {});
      } catch {}
    };
    try {
      while (true) {
        assertNotAborted(signal);
        const { done, value } = await abortableBodyRead(reader.read(), signal, cancel);
        if (done) break;
        let bytes;
        try {
          bytes = boundedBodyChunk(value, maxBytes - total);
        } catch (error) {
          cancel("Stored artifact exceeded its declared size limit.");
          throw error;
        }
        total += bytes.length;
        chunks.push(bytes);
      }
    } finally {
      if (signal?.aborted) cancel();
      try { reader.releaseLock(); } catch {}
    }
    return Buffer.concat(chunks, total);
  }
  if (body && typeof body[Symbol.asyncIterator] === "function") {
    const iterator = body[Symbol.asyncIterator]();
    const chunks = [];
    let total = 0;
    let cancelStarted = false;
    const cancel = () => {
      if (cancelStarted) return;
      cancelStarted = true;
      try {
        const closing = iterator.return?.();
        if (closing && typeof closing.catch === "function") closing.catch(() => {});
      } catch {}
      try { body.destroy?.(signal?.reason); } catch {}
    };
    try {
      while (true) {
        assertNotAborted(signal);
        const { done, value } = await abortableBodyRead(iterator.next(), signal, cancel);
        if (done) break;
        let bytes;
        try {
          bytes = boundedBodyChunk(value, maxBytes - total);
        } catch (error) {
          cancel();
          throw error;
        }
        total += bytes.length;
        chunks.push(bytes);
      }
    } finally {
      if (signal?.aborted) cancel();
    }
    return Buffer.concat(chunks, total);
  }
  fail("storage_read_failed", "Object storage returned a response body without a bounded streaming reader.");
}

function readText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail("storage_read_failed", "Stored artifact is not valid UTF-8.");
  }
}

function validateOptions(options) {
  requirePlainObject(options, "Object storage options");
  if (!options.client || typeof options.client.send !== "function") {
    fail("invalid_configuration", "An AWS SDK v3-compatible S3 client is required.");
  }
  for (const key of ["PutObjectCommand", "GetObjectCommand"]) {
    if (typeof options[key] !== "function") {
      fail("invalid_configuration", key + " constructor is required.");
    }
  }
  if (typeof options.bucket !== "string" || !BUCKET_PATTERN.test(options.bucket)) {
    fail("invalid_configuration", "A valid private object storage bucket name is required.");
  }
  if (options.bucketAccessLevel !== "private") {
    fail("invalid_configuration", "The configured artifact bucket must be explicitly declared private.");
  }
  return Object.freeze({
    client: options.client,
    bucket: options.bucket,
    prefix: normalizePrefix(options.prefix),
    PutObjectCommand: options.PutObjectCommand,
    GetObjectCommand: options.GetObjectCommand,
  });
}

export function createEntityCoreNeonObjectStorageArtifactStore(options) {
  const config = validateOptions(options);

  async function send(command, signal) {
    assertNotAborted(signal);
    try {
      return await config.client.send(command, signal ? { abortSignal: signal } : undefined);
    } catch (error) {
      if (signal?.aborted) {
        const aborted = new EntityCoreNeonObjectStorageError("aborted", "Artifact storage operation was cancelled.");
        aborted.cause = signal.reason;
        throw aborted;
      }
      throw error;
    }
  }

  async function putAndVerify(key, bytes, mediaType, metadata, signal) {
    assertNotAborted(signal);
    await send(new config.PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: bytes,
      ContentLength: bytes.length,
      ContentType: mediaType,
      Metadata: metadata,
    }), signal);

    const response = await send(new config.GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
    }), signal);
    if (response?.ContentLength !== bytes.length) {
      fail("storage_read_failed", "Object storage readback returned an unexpected byte length.");
    }
    if (response?.ContentType !== mediaType) {
      fail("storage_integrity_failed", "Object storage readback returned an unexpected media type.");
    }
    const readback = await bodyToBuffer(response.Body, bytes.length, signal);
    if (!readback.equals(bytes) || digestBytes(readback).slice("sha256:".length) !== metadata.sha256) {
      fail("storage_integrity_failed", "Object storage readback failed exact byte or SHA-256 verification.");
    }
    for (const [keyName, expected] of Object.entries(metadata)) {
      if (response?.Metadata?.[keyName] !== expected) {
        fail("storage_integrity_failed", "Object storage readback metadata does not match the stored object.");
      }
    }
  }

  async function writeArtifacts(request) {
    requirePlainObject(request, "Artifact write request");
    const ownerId = requireUuid(request.ownerId, "ownerId");
    const taskId = requireUuid(request.taskId, "taskId");
    const deliverableDigest = requireDigest(request.deliverableDigest, "deliverableDigest");
    if (request.signal !== undefined && !(request.signal instanceof AbortSignal)) {
      fail("invalid_request", "signal must be an AbortSignal when provided.");
    }
    const signal = request.signal;
    const rawArtifacts = request.artifacts;
    if (!Array.isArray(rawArtifacts) || rawArtifacts.length > MAX_ARTIFACT_COUNT) {
      fail("invalid_request", "Artifacts must be an array of at most ten entries.");
    }
    if (rawArtifacts.length === 0) {
      return Object.freeze({
        manifestRef: null,
        manifestSha256: null,
        artifactReceipts: Object.freeze([]),
      });
    }

    const artifacts = rawArtifacts.map(artifactBytes);
    const names = new Set(artifacts.map(artifact => artifact.name));
    if (names.size !== artifacts.length) {
      fail("invalid_request", "Artifact names must be unique within a deliverable.");
    }
    const totalBytes = artifacts.reduce((sum, artifact) => sum + artifact.byteLength, 0);
    if (totalBytes > MAX_TOTAL_BYTES) {
      fail("invalid_request", "Artifacts exceed the 512 KiB aggregate storage limit.");
    }

    const ownerHash = hashHex(ownerId);
    const digestHex = deliverableDigest.slice("sha256:".length);
    const receipts = [];

    try {
      for (const artifact of artifacts) {
        assertNotAborted(signal);
        const key = objectKeys({
          prefix: config.prefix,
          ownerHash,
          taskId,
          digestHex,
          name: artifact.name,
          artifactSha256: artifact.sha256.slice("sha256:".length),
        }).artifact;
        const metadata = Object.freeze({
          sha256: artifact.sha256.slice("sha256:".length),
          owner: ownerHash,
          task: taskId,
          name: hashHex(artifact.name),
        });
        await putAndVerify(key, artifact.bytes, artifact.mediaType, metadata, signal);
        receipts.push(Object.freeze({
          name: artifact.name,
          ref: objectRef(config.bucket, key),
          bytes: artifact.byteLength,
          sha256: artifact.sha256,
        }));
      }

      const manifest = Object.freeze({
        schema: "entity-core.artifact-manifest.v1",
        ownerHash,
        taskId,
        deliverableDigest,
        artifacts: receipts,
      });
      const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
      const manifestSha256 = digestBytes(manifestBytes);
      const manifestKey = objectKeys({
        prefix: config.prefix,
        ownerHash,
        taskId,
        digestHex,
        manifestSha256: manifestSha256.slice("sha256:".length),
      }).manifest;
      await putAndVerify(manifestKey, manifestBytes, "application/json", Object.freeze({
        sha256: manifestSha256.slice("sha256:".length),
        owner: ownerHash,
        task: taskId,
        name: hashHex("manifest.json"),
      }), signal);

      return Object.freeze({
        manifestRef: objectRef(config.bucket, manifestKey),
        manifestSha256,
        artifactReceipts: Object.freeze(receipts),
      });
    } catch (error) {
      if (error instanceof EntityCoreNeonObjectStorageError) throw error;
      const wrapped = new EntityCoreNeonObjectStorageError(
        "storage_write_failed",
        "Neon Object Storage write or readback failed; any partial objects remain unreferenced for ledger-based reconciliation.",
      );
      wrapped.cause = error;
      throw wrapped;
    }
  }

  async function readArtifact(request) {
    requirePlainObject(request, "Artifact read request");
    const ownerId = requireUuid(request.ownerId, "ownerId");
    const taskId = requireUuid(request.taskId, "taskId");
    const deliverableDigest = requireDigest(request.deliverableDigest, "deliverableDigest");
    const name = requireName(request.name);
    const expectedSha256 = requireDigest(request.expectedSha256, "expectedSha256");
    if (!Number.isInteger(request.expectedBytes) || request.expectedBytes < 0
      || request.expectedBytes > MAX_ARTIFACT_BYTES) {
      fail("invalid_request", "expectedBytes must be between zero and 128 KiB.");
    }
    if (request.signal !== undefined && !(request.signal instanceof AbortSignal)) {
      fail("invalid_request", "signal must be an AbortSignal when provided.");
    }
    const ownerHash = hashHex(ownerId);
    const key = objectKeys({
      prefix: config.prefix,
      ownerHash,
      taskId,
      digestHex: deliverableDigest.slice("sha256:".length),
      name,
      artifactSha256: expectedSha256.slice("sha256:".length),
    }).artifact;
    try {
      const response = await send(new config.GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
      }), request.signal);
      const mediaType = response?.ContentType;
      const expectedMediaType = Object.keys(MEDIA_EXTENSIONS).find(
        type => name.endsWith("." + MEDIA_EXTENSIONS[type])
      );
      if (mediaType !== expectedMediaType || !Number.isInteger(response?.ContentLength)
        || response.ContentLength < 0 || response.ContentLength > MAX_ARTIFACT_BYTES) {
        fail("storage_integrity_failed", "Stored artifact metadata is invalid.");
      }
      const bytes = await bodyToBuffer(response.Body, MAX_ARTIFACT_BYTES, request.signal);
      const sha256 = digestBytes(bytes);
      const metadata = response?.Metadata ?? {};
      if (metadata.owner !== ownerHash || metadata.task !== taskId
        || metadata.name !== hashHex(name)
        || metadata.sha256 !== sha256.slice("sha256:".length)
        || sha256 !== expectedSha256
        || bytes.length !== request.expectedBytes
        || response.ContentLength !== bytes.length) {
        fail("storage_integrity_failed", "Stored artifact failed owner, task, committed length or committed SHA-256 verification.");
      }
      return Object.freeze({
        name,
        mediaType,
        content: readText(bytes),
        bytes: bytes.length,
        sha256,
        ref: objectRef(config.bucket, key),
      });
    } catch (error) {
      if (error instanceof EntityCoreNeonObjectStorageError) throw error;
      const wrapped = new EntityCoreNeonObjectStorageError(
        "storage_read_failed",
        "Neon Object Storage artifact could not be read and verified.",
      );
      wrapped.cause = error;
      throw wrapped;
    }
  }

  return Object.freeze({
    writeArtifacts,
    readArtifact,
  });
}
