function cancelWithoutWaiting(cancel) {
  try {
    void Promise.resolve(cancel()).catch(() => {});
  } catch {}
}

export async function readLimitedResponseText(response, maxBytes, message = "Upstream response exceeded its size limit.") {
  if (!response || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError("A response and a positive integer byte limit are required.");
  }
  const error = () => {
    const failure = new Error(message);
    failure.code = "upstream_response_too_large";
    failure.statusCode = 502;
    return failure;
  };
  const declaredLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    cancelWithoutWaiting(() => response.body?.cancel?.());
    throw error();
  }

  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > maxBytes) throw error();
    return text;
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        cancelWithoutWaiting(() => reader.cancel());
        throw error();
      }
      chunks.push(chunk);
    }
  } finally {
    try { reader.releaseLock?.(); } catch {}
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return decoder.decode(combined);
}
