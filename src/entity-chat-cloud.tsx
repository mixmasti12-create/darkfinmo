import { useEffect, useState } from "react";
import { authConfigured, neonClient } from "./auth-client";
import {
  getEntityChatSyncPreference,
  getEntityChatSyncRuntimeOwner,
  setEntityChatSyncPreference,
  setEntityChatSyncRuntimeOwner,
} from "./entity-chat-sync-preferences.mjs";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "./account-session-guard.mjs";
import { isEntityCorePublicResearchChatResult } from "./entity-core-chat-result.mjs";
import {
  listEntityChatConversations,
  loadEntityChatConversation,
  saveEntityChatConversation,
  type EntityChatConversation,
} from "./entity-chat-store";

type CloudConversationRow = {
  user_id: string;
  conversation_id: string;
  title: string;
  updated_at: string;
};

type CloudConversationPayload = {
  format: "darkfinmo-entity-chat-conversation";
  formatVersion: 1;
  savedAt: string;
  conversation: EntityChatConversation;
};

const MAX_CLOUD_CONVERSATION_BYTES = 800_000;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The account conversation operation failed.";
}

function displayTime(value: string | null): string {
  if (!value) return "Not checked";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unknown";
}

async function getSignedInAccount() {
  if (!authConfigured || !neonClient) {
    throw new Error("Account conversation storage is not configured on this deployment.");
  }
  const userId = await readAuthenticatedUserId(neonClient);
  await assertAuthenticatedUserId(neonClient, userId);
  return { client: neonClient, userId };
}

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
}

function validHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isConversation(value: unknown): value is EntityChatConversation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.conversationId !== "string" || !row.conversationId || row.conversationId.length > 120) return false;
  if (typeof row.title !== "string" || row.title.length > 120) return false;
  if (!validTimestamp(row.createdAt) || !validTimestamp(row.updatedAt) || !Array.isArray(row.messages)) return false;
  if (row.messages.length > 200) return false;
  return row.messages.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const message = item as Record<string, unknown>;
    if ((message.role !== "user" && message.role !== "assistant")
      || typeof message.messageId !== "string" || !message.messageId || message.messageId.length > 120
      || !validTimestamp(message.createdAt)
      || typeof message.content !== "string" || message.content.length > 16_000) return false;

    if (message.attachments !== undefined) {
      if (!Array.isArray(message.attachments) || message.attachments.length > 3) return false;
      const validAttachments = message.attachments.every((attachment) => {
        if (!attachment || typeof attachment !== "object" || Array.isArray(attachment)) return false;
        const file = attachment as Record<string, unknown>;
        return typeof file.fileName === "string" && file.fileName.length <= 240
          && ["text", "markdown", "csv", "source-code", "word", "spreadsheet"].includes(String(file.kind))
          && typeof file.fileSize === "number" && Number.isInteger(file.fileSize)
          && file.fileSize > 0
          && file.fileSize <= (file.kind === "word" || file.kind === "spreadsheet" ? 5 * 1024 * 1024 : 256 * 1024)
          && typeof file.preview === "string" && file.preview.length <= 4_000
          && (file.warnings === undefined || (Array.isArray(file.warnings)
            && file.warnings.length <= 8
            && file.warnings.every((warning) => typeof warning === "string" && warning.length <= 500)));
      });
      if (!validAttachments) return false;
    }

    if (message.sources !== undefined) {
      if (!Array.isArray(message.sources) || message.sources.length > 6) return false;
      const validSources = message.sources.every((source) => {
        if (!source || typeof source !== "object" || Array.isArray(source)) return false;
        const item = source as Record<string, unknown>;
        return typeof item.title === "string" && item.title.length <= 220
          && validHttpsUrl(item.url)
          && typeof item.snippet === "string" && item.snippet.length <= 900
          && (item.publishedAt === null || (typeof item.publishedAt === "string" && item.publishedAt.length <= 100))
          && validTimestamp(item.retrievedAt)
          && (item.pageTitle === undefined || item.pageTitle === null || (typeof item.pageTitle === "string" && item.pageTitle.length <= 220))
          && (item.pagePublishedAt === undefined || item.pagePublishedAt === null || (typeof item.pagePublishedAt === "string" && item.pagePublishedAt.length <= 100))
          && (item.pageRetrievedAt === undefined || item.pageRetrievedAt === null || validTimestamp(item.pageRetrievedAt))
          && (item.pageExcerpt === undefined || item.pageExcerpt === null || (typeof item.pageExcerpt === "string" && item.pageExcerpt.length <= 2_200))
          && (item.pageStatus === undefined || item.pageStatus === null
            || item.pageStatus === "retrieved-unverified" || item.pageStatus === "search-snippet-only");
      });
      if (!validSources) return false;
    }

    if (message.result !== undefined
      && !isEntityCorePublicResearchChatResult(message.result, message.taskId)) return false;
    if (message.needs !== undefined
      && (!Array.isArray(message.needs) || message.needs.length > 5
        || !message.needs.every((need) => typeof need === "string" && need.length <= 500))) return false;
    if (message.taskId !== undefined && (typeof message.taskId !== "string" || message.taskId.length > 120)) return false;
    if (message.modelId !== undefined && message.modelId !== null
      && (typeof message.modelId !== "string" || message.modelId.length > 160)) return false;
    if (message.status !== undefined
      && !["complete", "failed", "needs-input", "waiting-for-approval"].includes(String(message.status))) return false;
    return true;
  });
}


function safeBrowserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

async function getOptionalSignedInAccount() {
  if (!authConfigured || !neonClient) return null;
  const session = await neonClient.auth.getSession();
  if (session.error) throw new Error("The signed-in account session could not be checked.");
  if (!session.data?.session) return null;
  const userId = await readAuthenticatedUserId(neonClient);
  await assertAuthenticatedUserId(neonClient, userId);
  return { client: neonClient, userId };
}

async function saveEntityChatAccountCopy(client: typeof neonClient, userId: string, conversation: EntityChatConversation) {
  if (!client || !isConversation(conversation)) {
    throw new Error("The conversation is not valid for account storage.");
  }
  const payload: CloudConversationPayload = {
    format: "darkfinmo-entity-chat-conversation",
    formatVersion: 1,
    savedAt: new Date().toISOString(),
    conversation,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
  if (bytes > MAX_CLOUD_CONVERSATION_BYTES) {
    throw new Error("This conversation exceeds the 800 KB account-copy limit. No cloud data was changed.");
  }
  await assertAuthenticatedUserId(client, userId);
  const existing = await client.from("user_entity_chat_conversations")
    .select("conversation_id")
    .eq("user_id", userId)
    .eq("conversation_id", conversation.conversationId)
    .limit(1);
  await assertAuthenticatedUserId(client, userId);
  if (existing.error) {
    throw new Error("The existing account copy could not be checked. " + String(existing.error.message ?? "").slice(0, 160));
  }
  const values = {
    user_id: userId,
    conversation_id: conversation.conversationId,
    title: conversation.title.slice(0, 120) || "New chat",
    payload,
    updated_at: new Date().toISOString(),
  };
  const write = Array.isArray(existing.data) && existing.data.length
    ? await client.from("user_entity_chat_conversations").update(values)
      .eq("user_id", userId).eq("conversation_id", conversation.conversationId)
      .select("conversation_id")
    : await client.from("user_entity_chat_conversations").insert(values).select("conversation_id");
  await assertAuthenticatedUserId(client, userId);
  if (write.error || !Array.isArray(write.data) || !write.data.length) {
    throw new Error("The account copy was not confirmed. " + String(write.error?.message ?? ""));
  }
}

export async function syncEntityChatConversationIfEnabled(conversation: EntityChatConversation): Promise<boolean> {
  const expectedUserId = getEntityChatSyncRuntimeOwner(conversation.conversationId);
  if (!expectedUserId) return false;
  const account = await getSignedInAccount();
  if (account.userId !== expectedUserId) {
    setEntityChatSyncRuntimeOwner(conversation.conversationId, null, false);
    throw new Error("The signed-in account changed. Automatic sync was stopped for this conversation.");
  }
  await saveEntityChatAccountCopy(account.client, account.userId, conversation);
  return true;
}

export function EntityChatCloud({ activeConversation, onRestored }: {
  activeConversation: EntityChatConversation | null;
  onRestored: (conversation: EntityChatConversation) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<CloudConversationRow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("Account copies are manual and per conversation. Local history remains on this browser unless you save a chat.");
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [accountEpoch, setAccountEpoch] = useState(0);
  const activeConversationId = activeConversation?.conversationId ?? "";

  useEffect(() => {
    const clearAccountRows = (notice: string) => {
      setRows([]);
      setSelectedId("");
      setLastCheckedAt(null);
      setMessage(notice);
    };
    const onSignedOut = () => {
      clearAccountRows("Signed out. Account conversation records are no longer shown.");
      setSyncEnabled(false);
      setEntityChatSyncRuntimeOwner(activeConversationId, null, false);
      setAccountEpoch(value => value + 1);
    };
    const onSignedIn = () => {
      clearAccountRows("Account changed. Checking this conversation's sync preference.");
      setAccountEpoch(value => value + 1);
    };
    window.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    window.addEventListener("darkfinmo:account-signed-in", onSignedIn);
    return () => {
      window.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
      window.removeEventListener("darkfinmo:account-signed-in", onSignedIn);
      setEntityChatSyncRuntimeOwner(activeConversationId, null, false);
    };
  }, [activeConversationId]);

  useEffect(() => {
    let mounted = true;
    setSyncEnabled(false);
    setEntityChatSyncRuntimeOwner(activeConversationId, null, false);
    if (!activeConversationId) return () => { mounted = false; };
    void getOptionalSignedInAccount().then(account => {
      if (!mounted) return;
      const enabled = Boolean(account && getEntityChatSyncPreference(
        safeBrowserStorage(), account.userId, activeConversationId,
      ));
      setEntityChatSyncRuntimeOwner(activeConversationId, account?.userId ?? null, enabled);
      setSyncEnabled(enabled);
    }).catch(() => {
      if (!mounted) return;
      setEntityChatSyncRuntimeOwner(activeConversationId, null, false);
      setSyncEnabled(false);
    });
    return () => { mounted = false; };
  }, [activeConversationId, accountEpoch]);

  useEffect(() => {
    const onSyncResult = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: string; success?: boolean; error?: string }>).detail;
      if (!detail || detail.conversationId !== activeConversationId) return;
      setMessage(detail.success
        ? "The latest conversation update was synced to your signed-in account."
        : "The local conversation is safe, but account sync failed: " + String(detail.error ?? "unknown error"));
    };
    window.addEventListener("darkfinmo:entity-chat-cloud-sync-result", onSyncResult);
    return () => window.removeEventListener("darkfinmo:entity-chat-cloud-sync-result", onSyncResult);
  }, [activeConversationId]);

  const setAutomaticSync = async (enabled: boolean) => {
    if (!activeConversation || !activeConversation.messages.length) {
      setMessage("Start a conversation before enabling account sync.");
      return;
    }
    if (!enabled) {
      const owner = getEntityChatSyncRuntimeOwner(activeConversation.conversationId);
      if (owner) setEntityChatSyncPreference(safeBrowserStorage(), owner, activeConversation.conversationId, false);
      setEntityChatSyncRuntimeOwner(activeConversation.conversationId, null, false);
      setSyncEnabled(false);
      setMessage("Automatic account sync is off for this conversation. Its existing account copy is not deleted.");
      return;
    }
    const accepted = window.confirm(
      "Enable automatic account sync for this conversation? New messages, assistant responses, source excerpts and attachment names/previews will be saved to your signed-in account. Original files are not uploaded. You can turn this off at any time."
    );
    if (!accepted) return;
    setBusy(true);
    setMessage("Enabling account sync and saving this conversation…");
    try {
      const { client, userId } = await getSignedInAccount();
      if (!setEntityChatSyncPreference(safeBrowserStorage(), userId, activeConversation.conversationId, true)) {
        throw new Error("This browser could not save the account-sync preference. Nothing was uploaded.");
      }
      setEntityChatSyncRuntimeOwner(activeConversation.conversationId, userId, true);
      try {
        await saveEntityChatAccountCopy(client, userId, activeConversation);
      } catch (error) {
        setEntityChatSyncPreference(safeBrowserStorage(), userId, activeConversation.conversationId, false);
        setEntityChatSyncRuntimeOwner(activeConversation.conversationId, null, false);
        throw error;
      }
      setSyncEnabled(true);
      const row: CloudConversationRow = {
        user_id: userId,
        conversation_id: activeConversation.conversationId,
        title: activeConversation.title.slice(0, 120) || "New chat",
        updated_at: new Date().toISOString(),
      };
      setRows(current => [row, ...current.filter(item => item.conversation_id !== row.conversation_id)]
        .sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at)));
      setSelectedId(activeConversation.conversationId);
      setMessage("Automatic sync is on for this conversation. New messages will be saved to your account. Original files remain on this device.");
    } catch (error) {
      setSyncEnabled(false);
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (quiet = false) => {
    setBusy(true);
    if (!quiet) setMessage("Checking private conversations for the signed-in account…");
    try {
      const { client, userId } = await getSignedInAccount();
      const response = await client.from("user_entity_chat_conversations")
        .select("user_id,conversation_id,title,updated_at")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(50);
      await assertAuthenticatedUserId(client, userId);
      if (response.error) {
        throw new Error("Account conversation storage is unavailable. Confirm migration 0014 is applied. " +
          String(response.error.message ?? "").slice(0, 180));
      }
      const records = (response.data ?? []) as CloudConversationRow[];
      if (records.some((item) => item.user_id !== userId)) {
        throw new Error("The account service returned a conversation outside the signed-in account. Nothing was displayed.");
      }
      setRows(records);
      setSelectedId((current) => records.some((item) => item.conversation_id === current)
        ? current : records[0]?.conversation_id ?? "");
      setLastCheckedAt(new Date().toISOString());
      setMessage(records.length
        ? records.length + " account conversation copy/copies available. Last checked " + displayTime(new Date().toISOString()) + "."
        : "No account conversation copies exist yet.");
    } catch (error) {
      setRows([]);
      setSelectedId("");
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const saveCurrent = async () => {
    if (!activeConversation || !activeConversation.messages.length) {
      setMessage("Start a conversation before saving an account copy.");
      return;
    }
    const accepted = window.confirm(
      "Save this conversation to your signed-in DarkFinMo account? This includes message text, assistant responses, source excerpts and attachment names/previews recorded in chat. Original files are not uploaded. Continue only if this conversation belongs to the signed-in account."
    );
    if (!accepted) return;
    setBusy(true);
    setMessage("Saving this conversation to the account…");
    try {
      const { client, userId } = await getSignedInAccount();
      await saveEntityChatAccountCopy(client, userId, activeConversation);
      await refresh(true);
      setMessage("Saved this conversation to the signed-in account. Original files remain on this device.");
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const restoreSelected = async () => {
    if (!selectedId) return;
    const accepted = window.confirm(
      "Restore the selected account conversation into this browser? Existing local conversations are never overwritten. Continue?"
    );
    if (!accepted) return;
    setBusy(true);
    setMessage("Loading the selected account conversation…");
    try {
      const { client, userId } = await getSignedInAccount();
      const response = await client.from("user_entity_chat_conversations")
        .select("user_id,conversation_id,payload,updated_at")
        .eq("user_id", userId)
        .eq("conversation_id", selectedId)
        .limit(1);
      await assertAuthenticatedUserId(client, userId);
      if (response.error) throw new Error("The account conversation could not be loaded. " + String(response.error.message ?? "").slice(0, 180));
      const rows = (response.data ?? []) as Array<{
        user_id: string;
        conversation_id: string;
        payload: unknown;
        updated_at: string;
      }>;
      const row = rows[0];
      if (!row || row.user_id !== userId) throw new Error("The selected conversation is not available in this account.");
      const payload = row.payload as Partial<CloudConversationPayload> | null;
      if (!payload || payload.format !== "darkfinmo-entity-chat-conversation" || payload.formatVersion !== 1
        || !isConversation(payload.conversation) || payload.conversation.conversationId !== row.conversation_id) {
        throw new Error("The saved conversation has an unsupported or invalid structure. Nothing was restored.");
      }
      const local = await loadEntityChatConversation(row.conversation_id);
      if (local) throw new Error("This conversation already exists in the current browser. It was not overwritten.");
      const localRows = await listEntityChatConversations();
      if (localRows.length >= 80) throw new Error("This browser already has 80 conversations. Delete or export local history before restoring another.");
      await saveEntityChatConversation(payload.conversation);
      onRestored(payload.conversation);
      setMessage("Restored “" + payload.conversation.title + "” to this browser. The account copy remains unchanged.");
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const removeSelected = async () => {
    if (!selectedId) return;
    const title = rows.find((item) => item.conversation_id === selectedId)?.title ?? "this conversation";
    if (!window.confirm("Permanently remove the account copy of “" + title + "”? The local browser copy will not be deleted.")) return;
    setBusy(true);
    setMessage("Removing the account copy…");
    try {
      const { client, userId } = await getSignedInAccount();
      const response = await client.from("user_entity_chat_conversations")
        .delete()
        .eq("user_id", userId)
        .eq("conversation_id", selectedId)
        .select("conversation_id");
      await assertAuthenticatedUserId(client, userId);
      if (response.error) throw new Error("The account copy could not be removed. " + String(response.error.message ?? "").slice(0, 180));
      if (!Array.isArray(response.data) || !response.data.length) throw new Error("The account copy was not found; nothing was removed.");
      setRows((current) => current.filter((item) => item.conversation_id !== selectedId));
      setSelectedId("");
      setMessage("Removed the account copy. Your local browser conversation is unchanged.");
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="entity-chat-cloud" aria-label="Account conversation copies">
      <strong>Account history</strong>
      <p>Conversation history stays in this browser unless you choose to save or sync it to your account.</p>
      <label className="entity-chat-cloud-sync-option">
        <input
          type="checkbox"
          checked={syncEnabled}
          onChange={(event) => void setAutomaticSync(event.target.checked)}
          disabled={busy || !activeConversation?.messages.length || !authConfigured}
        />
        <span>Automatically sync this conversation</span>
      </label>
      <small>Opt-in per conversation. Message text, assistant responses, source excerpts and attachment names/previews are synced; original files stay on this device.</small>
      <button type="button" onClick={() => void saveCurrent()} disabled={busy || !activeConversation?.messages.length}>
        Save current chat to account
      </button>
      <button type="button" onClick={() => void refresh()} disabled={busy}>Refresh account chats</button>
      <label>
        <span className="sr-only">Account conversation</span>
        <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)} disabled={busy || rows.length === 0}>
          {rows.length ? rows.map((item) => (
            <option key={item.conversation_id} value={item.conversation_id}>
              {item.title} · {displayTime(item.updated_at)}
            </option>
          )) : <option value="">No account chats loaded</option>}
        </select>
      </label>
      <div>
        <button type="button" onClick={() => void restoreSelected()} disabled={busy || !selectedId}>Restore selected</button>
        <button type="button" onClick={() => void removeSelected()} disabled={busy || !selectedId}>Delete account copy</button>
      </div>
      <small>Manual account copy · updated {displayTime(lastCheckedAt)}. Message text and source excerpts are saved only after confirmation; original files are never uploaded.</small>
      <p role="status" aria-live="polite">{message}</p>
    </section>
  );
}
