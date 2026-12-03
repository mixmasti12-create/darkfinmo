import { useEffect, useState } from "react";
import { authConfigured, neonClient } from "./auth-client";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "./account-session-guard.mjs";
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

function isConversation(value: unknown): value is EntityChatConversation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.conversationId !== "string" || !row.conversationId || row.conversationId.length > 120) return false;
  if (typeof row.title !== "string" || row.title.length > 120) return false;
  if (typeof row.createdAt !== "string" || typeof row.updatedAt !== "string" || !Array.isArray(row.messages)) return false;
  if (row.messages.length > 200) return false;
  return row.messages.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const message = item as Record<string, unknown>;
    return (message.role === "user" || message.role === "assistant")
      && typeof message.messageId === "string"
      && typeof message.createdAt === "string"
      && typeof message.content === "string"
      && message.content.length <= 16_000;
  });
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

  useEffect(() => {
    const onSignedOut = () => {
      setRows([]);
      setSelectedId("");
      setLastCheckedAt(null);
      setMessage("Signed out. Account conversation records are no longer shown.");
    };
    window.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    return () => window.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
  }, []);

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
      const payload: CloudConversationPayload = {
        format: "darkfinmo-entity-chat-conversation",
        formatVersion: 1,
        savedAt: new Date().toISOString(),
        conversation: activeConversation,
      };
      const bytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
      if (bytes > MAX_CLOUD_CONVERSATION_BYTES) {
        throw new Error("This conversation exceeds the 800 KB account-copy limit. No cloud data was changed.");
      }
      await assertAuthenticatedUserId(client, userId);
      const existing = await client.from("user_entity_chat_conversations")
        .select("conversation_id")
        .eq("user_id", userId)
        .eq("conversation_id", activeConversation.conversationId)
        .limit(1);
      await assertAuthenticatedUserId(client, userId);
      if (existing.error) throw new Error("The existing account copy could not be checked. " + String(existing.error.message ?? "").slice(0, 160));
      const values = {
        user_id: userId,
        conversation_id: activeConversation.conversationId,
        title: activeConversation.title.slice(0, 120) || "New chat",
        payload,
        updated_at: new Date().toISOString(),
      };
      const write = Array.isArray(existing.data) && existing.data.length
        ? await client.from("user_entity_chat_conversations").update(values)
          .eq("user_id", userId).eq("conversation_id", activeConversation.conversationId)
          .select("conversation_id")
        : await client.from("user_entity_chat_conversations").insert(values).select("conversation_id");
      await assertAuthenticatedUserId(client, userId);
      if (write.error || !Array.isArray(write.data) || !write.data.length) {
        throw new Error("The account copy was not confirmed. " + String(write.error?.message ?? ""));
      }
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
      <p>Save one chat at a time to your account for access on another device. Transfers are manual.</p>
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
