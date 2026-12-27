/**
 * Read a same-origin research response without converting owner cancellation
 * into a normal malformed/unavailable JSON result.
 */
export async function readEntityCoreResearchResponseJson(response, parentSignal) {
  if (!response || typeof response.json !== "function") {
    throw new TypeError("A research response with a JSON reader is required.");
  }
  if (parentSignal?.aborted) {
    throw parentSignal.reason ?? new Error("Parent task cancelled research.");
  }
  try {
    const body = await response.json();
    if (parentSignal?.aborted) {
      throw parentSignal.reason ?? new Error("Parent task cancelled research.");
    }
    return body;
  } catch (caught) {
    if (parentSignal?.aborted) throw parentSignal.reason ?? caught;
    return null;
  }
}
