export interface BrowserModelRegistrationKernelStatus {
  loaded: boolean;
  loading: boolean;
  modelId: string | null;
  modelAttestation: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Bind model registration to the active shared-kernel load.
 *
 * The request body is untrusted: discard any attestation it contains. Only
 * copy the attestation from the kernel snapshot when that exact model is fully
 * loaded. This prevents stale persisted attestations and caller-created hash
 * records from making an unloaded model benchmark-eligible.
 */
export function createModelRegistrationRequestBody(
  body: Record<string, unknown>,
  kernel: BrowserModelRegistrationKernelStatus,
): Record<string, unknown> {
  const requestBody = { ...body };
  delete requestBody.attestation;
  const modelName = typeof requestBody.modelName === "string"
    ? requestBody.modelName
    : null;
  const attestation = kernel.modelAttestation;
  const activeModelMatches = kernel.loaded === true
    && kernel.loading === false
    && modelName !== null
    && kernel.modelId === modelName
    && isRecord(attestation)
    && attestation.modelId === modelName;

  return activeModelMatches
    ? { ...requestBody, attestation }
    : requestBody;
}

/**
 * The registry must never create an installed model record without the
 * attestation injected from the current, fully loaded shared-kernel snapshot.
 */
export function requireCurrentModelRegistrationAttestation(
  body: Record<string, unknown>,
  modelName: string,
): Record<string, unknown> {
  const attestation = isRecord(body.attestation) ? body.attestation : null;
  if (!attestation || attestation.modelId !== modelName) {
    throw new Error("Browser model registration requires the current active-kernel attestation for the selected model.");
  }
  return attestation;
}
