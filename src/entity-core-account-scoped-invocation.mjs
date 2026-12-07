const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Bind local invocation metadata to the currently authenticated account.
 * Caller-provided account IDs are ignored. Signed-out records can still be
 * retained for local diagnostics, but remain ineligible for account evidence.
 */
export function createAccountScopedEntityModelInvocationRecorder({ getSession, recordInvocation } = {}) {
  if (typeof getSession !== "function" || typeof recordInvocation !== "function") {
    throw new TypeError("Account-scoped invocation recording requires session and persistence functions.");
  }
  return async function recordAccountScopedInvocation(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Model invocation must be a structured record.");
    }
    const { accountId: _untrustedAccountId, ...record } = input;
    const response = await getSession();
    if (response?.error) throw new Error("The active account could not be verified for model invocation recording.");
    const userId = response?.data?.user?.id ?? response?.data?.session?.user?.id ?? null;
    if (userId !== null && (typeof userId !== "string" || !UUID.test(userId))) {
      throw new Error("The authenticated account identity is invalid.");
    }
    return recordInvocation({
      ...record,
      ...(userId ? { accountId: userId.toLowerCase() } : {}),
    });
  };
}
