-- Per-conversation account copies for Entity Core.
-- Upload is explicit per conversation; browser-local history remains the default.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_entity_chat_conversations (
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  conversation_id text NOT NULL CHECK (length(conversation_id) BETWEEN 1 AND 120),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload) = 'object'
    AND pg_column_size(payload) <= 900000
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_entity_chat_conversations_owner_conversation_pk
    PRIMARY KEY (user_id, conversation_id),
  CONSTRAINT user_entity_chat_conversations_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS user_entity_chat_conversations_owner_updated_idx
  ON public.user_entity_chat_conversations (user_id, updated_at DESC);

ALTER TABLE public.user_entity_chat_conversations ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.user_entity_chat_conversations
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_entity_chat_conversations
  TO authenticated;

DROP POLICY IF EXISTS user_entity_chat_conversations_owner_select
  ON public.user_entity_chat_conversations;
DROP POLICY IF EXISTS user_entity_chat_conversations_owner_insert
  ON public.user_entity_chat_conversations;
DROP POLICY IF EXISTS user_entity_chat_conversations_owner_update
  ON public.user_entity_chat_conversations;
DROP POLICY IF EXISTS user_entity_chat_conversations_owner_delete
  ON public.user_entity_chat_conversations;

CREATE POLICY user_entity_chat_conversations_owner_select
  ON public.user_entity_chat_conversations
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_entity_chat_conversations_owner_insert
  ON public.user_entity_chat_conversations
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_entity_chat_conversations_owner_update
  ON public.user_entity_chat_conversations
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_entity_chat_conversations_owner_delete
  ON public.user_entity_chat_conversations
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

COMMIT;
