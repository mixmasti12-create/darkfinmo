/**
 * Browser-local model records must not accept a caller-created digest.
 *
 * Until the loader produces a verified artifact attestation, model identity
 * remains unqualified and cannot unlock exact-model benchmark receipts.
 */
export function rejectUnverifiedModelDigest(value) {
  if (value === undefined || value === null) return null;
  throw new Error(
    "A caller-supplied model digest is not accepted; a trusted loader attestation is required before model artifact identity can be recorded.",
  );
}
