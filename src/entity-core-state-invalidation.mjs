const CHANNEL_NAME = "darkfinmo:entity-core-state";
const INVALIDATION_TYPE = "entity-core-state-invalidated";

function isChannelConstructor(value) {
  return typeof value === "function";
}

/**
 * Notify other same-origin tabs that Entity Core's shared IndexedDB snapshot
 * was replaced by a recovery restore. The message contains no task or owner
 * data; receivers must reload the authoritative IndexedDB record.
 */
export function broadcastEntityCoreStateInvalidation(Channel = globalThis.BroadcastChannel) {
  if (!isChannelConstructor(Channel)) return false;
  let channel;
  try {
    channel = new Channel(CHANNEL_NAME);
    channel.postMessage({ type: INVALIDATION_TYPE, version: 1 });
    return true;
  } catch {
    return false;
  } finally {
    try { channel?.close(); } catch { /* The notification is best-effort. */ }
  }
}

/**
 * Subscribe an open Entity Core tab to recovery invalidations from another tab.
 * The caller is responsible for reloading IndexedDB before applying state.
 */
export function subscribeEntityCoreStateInvalidation(onInvalidated, Channel = globalThis.BroadcastChannel) {
  if (typeof onInvalidated !== "function" || !isChannelConstructor(Channel)) return () => {};
  let channel;
  const handler = (event) => {
    const message = event?.data;
    if (message?.type === INVALIDATION_TYPE && message.version === 1) onInvalidated();
  };
  try {
    channel = new Channel(CHANNEL_NAME);
    if (typeof channel.addEventListener === "function") {
      channel.addEventListener("message", handler);
    } else {
      channel.onmessage = handler;
    }
  } catch {
    try { channel?.close(); } catch { /* Ignore unsupported broadcast channels. */ }
    return () => {};
  }
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try {
      if (typeof channel.removeEventListener === "function") {
        channel.removeEventListener("message", handler);
      } else if (channel.onmessage === handler) {
        channel.onmessage = null;
      }
      channel.close();
    } catch {
      // A closed tab or browser context may already have released the channel.
    }
  };
}
