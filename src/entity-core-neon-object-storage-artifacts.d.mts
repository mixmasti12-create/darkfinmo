export declare class EntityCoreNeonObjectStorageError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export type EntityCoreNeonObjectStorageMediaType =
  | "text/plain"
  | "text/markdown"
  | "text/csv"
  | "application/json";

export interface EntityCoreNeonObjectStorageArtifactInput {
  name: string;
  mediaType: EntityCoreNeonObjectStorageMediaType;
  content: string;
  bytes: number;
  /** SHA-256 of the exact UTF-8 bytes, formatted as sha256:<64 lowercase hex>. */
  sha256: string;
}

export interface EntityCoreNeonObjectStorageReceipt {
  name: string;
  /** Opaque internal reference. Resolve through the authorized application API, never as a public URL. */
  ref: string;
  bytes: number;
  sha256: string;
}

export interface EntityCoreNeonObjectStorageWriteRequest {
  ownerId: string;
  taskId: string;
  deliverableDigest: string;
  artifacts: readonly EntityCoreNeonObjectStorageArtifactInput[];
  signal?: AbortSignal;
}

export interface EntityCoreNeonObjectStorageWriteResult {
  /** Manifest is written after and verifies all artifact objects. Null for an empty artifact list. */
  manifestRef: string | null;
  manifestSha256: string | null;
  artifactReceipts: readonly EntityCoreNeonObjectStorageReceipt[];
}

export interface EntityCoreNeonObjectStorageReadRequest {
  ownerId: string;
  taskId: string;
  deliverableDigest: string;
  name: string;
  /** SHA-256 from the committed PostgreSQL artifact receipt. */
  expectedSha256: string;
  /** Exact byte length from the committed PostgreSQL artifact receipt. */
  expectedBytes: number;
  signal?: AbortSignal;
}

export interface EntityCoreNeonObjectStorageReadResult extends EntityCoreNeonObjectStorageReceipt {
  mediaType: EntityCoreNeonObjectStorageMediaType;
  content: string;
}

export interface EntityCoreNeonObjectStorageS3Client {
  /** Structural adapter for an AWS SDK v3 S3Client. */
  send(command: any, options?: any): Promise<any>;
}

export interface EntityCoreNeonObjectStorageCommandConstructor {
  new (input: Record<string, unknown>): unknown;
}

export interface EntityCoreNeonObjectStorageOptions {
  /** Use a private Neon Object Storage bucket. Public-read buckets are rejected. */
  bucket: string;
  /** Explicit caller attestation; verify the actual Neon bucket access level before deployment. */
  bucketAccessLevel: "private";
  /** AWS SDK v3-compatible S3 client configured for the target Neon branch endpoint. */
  client: EntityCoreNeonObjectStorageS3Client;
  PutObjectCommand: EntityCoreNeonObjectStorageCommandConstructor;
  GetObjectCommand: EntityCoreNeonObjectStorageCommandConstructor;
  DeleteObjectCommand: EntityCoreNeonObjectStorageCommandConstructor;
  prefix?: string;
}

export interface EntityCoreNeonObjectStorageArtifactStore {
  /**
   * Writes deterministic owner/task/digest-scoped artifact objects and a
   * verified manifest last. Caller must commit refs and deliverable digest in
   * the canonical PostgreSQL transaction; this is not a cross-store transaction.
   */
  writeArtifacts(
    request: EntityCoreNeonObjectStorageWriteRequest,
  ): Promise<EntityCoreNeonObjectStorageWriteResult>;
  /**
   * Reads and re-hashes an artifact. Caller must first authorize the request
   * against a committed Entity Core evidence reference.
   */
  readArtifact(
    request: EntityCoreNeonObjectStorageReadRequest,
  ): Promise<EntityCoreNeonObjectStorageReadResult>;
}

/**
 * Create a branch-specific Neon Object Storage artifact store. Supply an
 * AWS SDK v3-compatible client and its S3 command constructors.
 */
export declare function createEntityCoreNeonObjectStorageArtifactStore(
  options: EntityCoreNeonObjectStorageOptions,
): EntityCoreNeonObjectStorageArtifactStore;
