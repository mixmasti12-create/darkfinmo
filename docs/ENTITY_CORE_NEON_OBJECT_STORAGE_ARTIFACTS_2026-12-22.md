# Entity Core Neon Object Storage artifact adapter — 22 December 2026

## Purpose

This note defines the bounded artifact-storage adapter added by PR #786. It is a server-side storage primitive for the existing Entity Core deliverable/evidence contract. It is not a new task ledger, worker, queue, public file service or owner-facing download feature.

The implementation is in:

- `src/entity-core-neon-object-storage-artifacts.mjs`
- `src/entity-core-neon-object-storage-artifacts.d.mts`
- `scripts/entity-core-neon-object-storage-artifacts.test.mjs`

## Storage contract

The adapter accepts an injected AWS SDK v3-compatible S3 client and the `PutObjectCommand` and `GetObjectCommand` constructors. The host is responsible for configuring the client with the matching Neon branch endpoint, region, path-style addressing and server-only credential. The required `bucketAccessLevel: "private"` setting is a caller attestation; the deployment operator must independently verify the bucket's actual Neon access level.

Each artifact is validated again at the persistence boundary:

- Canonical UUID owner and task identity.
- Canonical `sha256:<64 lowercase hex>` deliverable and artifact digests.
- At most 10 artifacts, 128 KiB per object, 512 KiB aggregate.
- UTF-8 text only: `.txt`, `.md`, `.csv`, and `.json`.
- Exact declared byte length and SHA-256 must match the supplied bytes.
- Names must be simple file names; traversal, duplicate names and unsupported media types are rejected.

Object keys include the versioned prefix, SHA-256 of the owner UUID, task UUID and deliverable digest. Artifact paths additionally include the artifact SHA-256 and a hash of the validated name; manifest paths include the manifest SHA-256. Different bytes therefore receive different references even when the owner/task/deliverable envelope is reused. Raw owner IDs are not included in object keys or returned refs. Objects are written sequentially, read back through a bounded streaming reader and compared byte-for-byte and by SHA-256/metadata. The reader enforces the byte ceiling while consuming chunks and does not use unbounded whole-body conversion helpers. A JSON manifest binding the deliverable digest to the ordered artifact receipts is written and verified last.

A returned reference is an opaque internal `neon-s3://` identifier, not a browser URL or signed URL. The application must authorize a committed Entity Core evidence reference before calling `readArtifact` and pass the expected SHA-256 and byte length from that committed PostgreSQL receipt; the adapter itself is not the authorization layer.

## Transaction boundary and failure semantics

Object Storage and PostgreSQL do not share a transaction. The adapter therefore does **not** claim an atomic cross-store commit.

The future canonical writer must:

1. Check owner/task fences, cancellation, deadline, budget and permission state in the PostgreSQL transaction.
2. Call this adapter to write and readback-verify staged artifact objects and the manifest.
3. Persist the returned artifact refs, manifest ref and deliverable digest in the same canonical task/evidence transaction.
4. Commit only after the database checks succeed.

If the database transaction fails after the objects were stored, the objects are orphaned and must remain inaccessible through the application because no committed evidence row authorizes them. Identical content produces the same content-addressed reference. Failed or ambiguous writes leave any staged objects unreferenced; the adapter does not automatically delete them. This avoids deleting an object another concurrent request may already have committed. A future bounded orphan reconciler may delete only objects proven unreferenced by the canonical database ledger after a conservative grace period, and must have its own review and acceptance tests.

This PR does not implement step 1 or 3, an orphan reconciler, worker/scheduler wiring, or production download routes.

## Credential and bucket policy

Use a **private** bucket. The Neon storage credential is a branch-scoped credential with `storage:read` and `storage:write` scopes. Those scopes are broad: a holder can read, overwrite and delete objects across every bucket on that branch and its child branches. Keep it server-side only. Do not put credentials in browser bundles, owner-visible chat, task payloads, sandbox capabilities, evidence or logs. A database role password is not an S3 credential.

Expected AWS SDK v3 configuration (the caller owns this configuration and dependency):

```js
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";

const client = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

const store = createEntityCoreNeonObjectStorageArtifactStore({
  client,
  bucket: process.env.ENTITY_CORE_ARTIFACT_BUCKET,
  bucketAccessLevel: "private", // configuration attestation; verify the Neon bucket itself is private
  PutObjectCommand,
  GetObjectCommand,
});
```

The SDK package and server environment wiring are intentionally not added by this adapter PR; add and lock them only in the integration change that owns the deployment configuration.

## Current Neon environment evidence

Read-only inspection on 22 December 2026 found:

- Neon Object Storage is enabled on production branch `br-withered-dust-big1cizz`, region `ap-southeast-1` (Singapore).
- There are currently zero buckets on that branch.
- The project has an existing scoped Object Storage credential with read/write scopes. No credential was created, disclosed or rotated during this work.
- No object was uploaded, no bucket was created, and no Neon database row or schema was changed.

The project is on the Neon Free plan. Neon documents a 5 GB Free-plan Object Storage allowance and lists Singapore as a supported region. Readback verification adds egress, which counts against the project's shared public network-transfer allowance. Keep artifact sizes bounded and monitor usage before enabling production writes.

## Acceptance still required

- Provision a private bucket on an approved branch and verify its access level.
- Integrate the S3 client configuration in server-only runtime code; update the dependency lockfile.
- Integrate artifact and manifest refs with the canonical PostgreSQL transaction and exact S3 sandbox writer contract.
- Test branch isolation, owner authorization, cancellation during network I/O, network ambiguity, retry/idempotency, ledger-aware orphan reconciliation against an isolated Neon branch.
- Verify quotas, egress and retention policy on the Free plan.
- Obtain independent security review and explicit owner commissioning before any production write path is enabled.

No production bucket, credential, database migration, worker, timer, queue poller or autonomous execution is activated by this PR.

## References

- [Neon Object Storage overview](https://neon.com/docs/storage/overview)
- [Neon Object Storage S3 support](https://neon.com/docs/storage/overview)
- [Neon Object Storage browser credential security considerations](https://neon.com/docs/storage/uploads/uppy-browser-signing)
- [Neon Free plan limits](https://neon.com/docs/introduction/plans)
