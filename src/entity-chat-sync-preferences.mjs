const KEY_PREFIX = "darkfinmo:entity-chat-sync:v1:";
const runtimeOwners = new Map();

function validPart(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

function preferenceKey(userId, conversationId) {
  if (!validPart(userId) || !validPart(conversationId)) return null;
  return KEY_PREFIX + encodeURIComponent(userId) + ":" + encodeURIComponent(conversationId);
}

export function getEntityChatSyncPreference(storage, userId, conversationId) {
  const key = preferenceKey(userId, conversationId);
  if (!key || !storage || typeof storage.getItem !== "function") return false;
  try {
    return storage.getItem(key) === "enabled";
  } catch {
    return false;
  }
}

export function setEntityChatSyncPreference(storage, userId, conversationId, enabled) {
  const key = preferenceKey(userId, conversationId);
  if (!key || !storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(key, enabled === true ? "enabled" : "disabled");
    return true;
  } catch {
    return false;
  }
}

export function setEntityChatSyncRuntimeOwner(conversationId, userId, enabled) {
  if (!validPart(conversationId)) return;
  if (enabled === true && validPart(userId)) {
    runtimeOwners.set(conversationId, userId);
  } else {
    runtimeOwners.delete(conversationId);
  }
}

export function getEntityChatSyncRuntimeOwner(conversationId) {
  if (!validPart(conversationId)) return null;
  return runtimeOwners.get(conversationId) ?? null;
}

export function clearEntityChatSyncRuntimeOwners() {
  runtimeOwners.clear();
}
