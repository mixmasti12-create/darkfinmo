import {
  getBrowserModelArtifactPin,
  getBrowserModelIntegrityFiles,
} from "../browser-model-artifact-manifest.ts";

const SHA256 = /^[a-f0-9]{64}$/i;
const SHA1 = /^[a-f0-9]{40}$/i;
export const BROWSER_MODEL_LOADER_ATTESTATION_VERSION = 2;

/**
 * Browser-local model records must not accept a caller-created digest.
 * The digest is accepted only when a complete, loader-generated manifest
 * attestation covers every pinned config, tokenizer, tensor shard and WASM file.
 */
export function rejectUnverifiedModelDigest(value) {
  if (value === undefined || value === null) return null;
  throw new Error(
    "A caller-supplied model digest is not accepted; a trusted loader attestation is required before model artifact identity can be recorded.",
  );
}

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function digestHex(bytes) {
  return [...new Uint8Array(bytes)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Json(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    throw new Error("Web Crypto is required to validate browser model attestation.");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return "sha256:" + digestHex(await globalThis.crypto.subtle.digest("SHA-256", bytes));
}

/**
 * Builds the canonical whole-model identity only after the integrity worker
 * supplies one successful byte-level verification record for every pinned file.
 */
export async function createBrowserModelLoaderAttestation(modelId, verifiedFiles, verifiedAt = new Date().toISOString()) {
  const pin = getBrowserModelArtifactPin(modelId);
  if (!pin) throw new Error("No reviewed Browser model artifact pin exists for this model.");
  const expectedFiles = getBrowserModelIntegrityFiles(modelId);
  if (!Array.isArray(verifiedFiles)) {
    throw new TypeError("Browser model attestation files must be an array.");
  }
  const timestamp = typeof verifiedAt === "string" ? Date.parse(verifiedAt) : NaN;
  if (!Number.isFinite(timestamp)) throw new Error("Browser model attestation timestamp is invalid.");

  const suppliedByPath = new Map();
  for (const record of verifiedFiles) {
    const item = object(record);
    if (!item || typeof item.path !== "string" || suppliedByPath.has(item.path)) {
      throw new Error("Browser model attestation contains an invalid or duplicate file record.");
    }
    suppliedByPath.set(item.path, item);
  }
  if (verifiedFiles.length !== expectedFiles.length || suppliedByPath.size !== expectedFiles.length) {
    throw new Error("A complete Browser model attestation must cover every pinned artifact exactly once.");
  }

  const files = expectedFiles.map((expected) => {
    const actual = suppliedByPath.get(expected.path);
    if (!actual
      || actual.cacheName !== expected.cacheName
      || actual.algorithm !== expected.algorithm
      || actual.expected !== expected.expected
      || actual.size !== expected.size
    ) {
      throw new Error("Browser model attestation does not match the exact pinned manifest for " + expected.path + ".");
    }
    if (expected.algorithm === "git-sha1") {
      if (!SHA1.test(String(actual.actualGitBlobSha1 ?? ""))
        || actual.actualGitBlobSha1.toLowerCase() !== expected.expected.toLowerCase()
        || actual.actualSha256 !== null) {
        throw new Error("Browser model Git blob verification is missing or mismatched for " + expected.path + ".");
      }
    } else if (actual.actualGitBlobSha1 !== null && actual.actualGitBlobSha1 !== undefined) {
      throw new Error("SHA-256 model artifacts cannot include a Git blob verification value.");
    }
    if (expected.algorithm === "sha256"
      && (!SHA256.test(String(actual.actualSha256 ?? ""))
        || actual.actualSha256.toLowerCase() !== expected.expected.toLowerCase())) {
      throw new Error("Browser model SHA-256 verification is missing or mismatched for " + expected.path + ".");
    }
    return {
      path: expected.path,
      cacheName: expected.cacheName,
      algorithm: expected.algorithm,
      expected: expected.expected,
      size: expected.size,
      actualGitBlobSha1: expected.algorithm === "git-sha1" ? actual.actualGitBlobSha1.toLowerCase() : null,
      actualSha256: expected.algorithm === "sha256" ? actual.actualSha256.toLowerCase() : null,
    };
  }).sort((left, right) => left.path.localeCompare(right.path));

  if (suppliedByPath.size !== expectedFiles.length) {
    throw new Error("Browser model attestation contains an artifact outside the pinned manifest.");
  }

  const material = {
    attestationVersion: BROWSER_MODEL_LOADER_ATTESTATION_VERSION,
    modelId: pin.modelId,
    modelRepository: pin.modelRepository,
    modelRevision: pin.modelRevision,
    webLlmPackageVersion: pin.webLlmPackageVersion,
    modelLibraryRepositoryRevision: pin.modelLibraryRepositoryRevision,
    modelLibrarySha256: pin.modelLibrarySha256,
    weightsContentVerified: pin.weightsContentVerified,
    benchmarkEligible: pin.benchmarkEligible,
    files,
  };
  const modelDigest = await sha256Json(material);
  return Object.freeze({
    ...material,
    modelDigest,
    verifiedAt: new Date(timestamp).toISOString(),
  });
}

/**
 * Benchmark eligibility is controlled by the reviewed static manifest, not by
 * the mere existence of a loader attestation. The attestation must first have
 * been independently canonicalized by verifyBrowserModelLoaderAttestation.
 */
export function isBrowserModelBenchmarkEligible(value) {
  const candidate = object(value);
  if (!candidate || typeof candidate.modelId !== "string") return false;
  const pin = getBrowserModelArtifactPin(candidate.modelId);
  return Boolean(
    pin
    && pin.weightsContentVerified === true
    && pin.benchmarkEligible === true
    && candidate.weightsContentVerified === true
    && candidate.benchmarkEligible === true
    && typeof candidate.modelDigest === "string"
    && /^sha256:[a-f0-9]{64}$/i.test(candidate.modelDigest),
  );
}

/**
 * Rebuilds the canonical attestation from the reviewed static manifest and
 * independently recomputes its composite SHA-256 before the registry persists it.
 */
export async function verifyBrowserModelLoaderAttestation(value, expectedModelId) {
  const input = object(value);
  if (!input || input.modelId !== expectedModelId) {
    throw new Error("Browser model loader attestation does not identify the loaded model.");
  }
  const canonical = await createBrowserModelLoaderAttestation(
    expectedModelId,
    input.files,
    input.verifiedAt,
  );
  if (input.attestationVersion !== canonical.attestationVersion
    || input.modelRepository !== canonical.modelRepository
    || input.modelRevision !== canonical.modelRevision
    || input.webLlmPackageVersion !== canonical.webLlmPackageVersion
    || input.modelLibraryRepositoryRevision !== canonical.modelLibraryRepositoryRevision
    || input.modelLibrarySha256 !== canonical.modelLibrarySha256
    || input.weightsContentVerified !== canonical.weightsContentVerified
    || input.benchmarkEligible !== canonical.benchmarkEligible
    || input.modelDigest !== canonical.modelDigest
    || Object.keys(input).sort().join("|") !== Object.keys(canonical).sort().join("|")) {
    throw new Error("Browser model loader attestation is incomplete or its composite SHA-256 does not match.");
  }
  return canonical;
}
