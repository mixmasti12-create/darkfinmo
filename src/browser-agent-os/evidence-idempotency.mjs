function canonicalSourceUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length > 2_048) {
    throw new Error("Evidence source URL must be a bounded HTTPS URL.");
  }
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Evidence source URL is invalid.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Evidence source identity requires a credential-free HTTPS URL.");
  }
  // URL fragments are client-side navigation state and do not identify a
  // separately retrieved public source.
  url.hash = "";
  return url.toString();
}

/**
 * Create a task- and source-bound evidence idempotency key.
 *
 * The full scope (for example task + research proposal) and canonical URL are
 * hashed together so keys stay below the Agent OS ledger's 180-character cap.
 */
export async function createSourceEvidenceIdempotencyKey(scope, sourceUrl) {
  if (typeof scope !== "string" || !scope.trim() || scope.length > 500) {
    throw new Error("Evidence idempotency scope must be non-empty bounded text.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto is required for source-bound evidence idempotency.");
  }
  const identity = JSON.stringify({
    scope: scope.trim(),
    sourceUrl: canonicalSourceUrl(sourceUrl),
  });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return "source:" + hex;
}

/**
 * Require an existing idempotency record to belong to the requested source.
 * Fragments are ignored because they do not identify a separately fetched URL.
 */
export function assertEvidenceSourceIdentity(existingSourceUrl, requestedSourceUrl) {
  if (canonicalSourceUrl(existingSourceUrl) !== canonicalSourceUrl(requestedSourceUrl)) {
    throw new Error("Evidence idempotency key was already used for a different source URL; refusing to reuse an unrelated evidence record.");
  }
  return true;
}
