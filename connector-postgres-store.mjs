const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATE_HASH = /^[a-f0-9]{64}$/;
const CONNECTORS = new Set(["github", "render"]);
const MAX_SECRET_RECORD_BYTES = 24 * 1024;

function invalid(message) {
  const error = new Error(message);
  error.code = "connector_store_invalid_input";
  error.statusCode = 400;
  return error;
}
function requireUserId(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw invalid("A verified account UUID is required.");
  return value.toLowerCase();
}
function requireConnector(value) {
  if (!CONNECTORS.has(value)) throw invalid("Unsupported connector.");
  return value;
}
function requireText(value, label, max, pattern) {
  if (typeof value !== "string") throw invalid(label + " must be text.");
  const normalized = value.trim();
  if (!normalized || normalized.length > max || (pattern && !pattern.test(normalized))) throw invalid(label + " is invalid.");
  return normalized;
}
function requireSecretRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.version !== 2 || value.algorithm !== "aes-256-gcm" ||
      typeof value.keyVersion !== "string" || !/^[A-Za-z0-9._-]{1,32}$/.test(value.keyVersion) ||
      typeof value.iv !== "string" || typeof value.authTag !== "string" || typeof value.ciphertext !== "string") {
    throw invalid("An AES-256-GCM encrypted credential record is required.");
  }
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded, "utf8") > MAX_SECRET_RECORD_BYTES) throw invalid("Encrypted credential record exceeds the storage limit.");
  return encoded;
}
function validateSecretKey(connectorId, resourceId, secretKind) {
  requireConnector(connectorId);
  requireText(resourceId, "Resource identifier", 160, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
  if ((connectorId === "github" && secretKind !== "github_user_tokens") ||
      (connectorId === "render" && secretKind !== "render_api_key")) {
    throw invalid("Secret kind does not match the connector.");
  }
}

/**
 * Server-only Postgres connector store. The private database connection must
 * be authorized to SET ROLE darkfinmo_connector_service. Each operation sets
 * the verified Neon Auth subject in transaction-local JWT claims so RLS binds
 * every row to the authenticated DarkFinMo owner.
 */
export function createPostgresConnectorStore({ pool, now = () => new Date() } = {}) {
  if (!pool || typeof pool.connect !== "function" || typeof now !== "function") {
    throw new Error("A Postgres pool and clock are required.");
  }

  async function withUser(userIdInput, action) {
    const userId = requireUserId(userIdInput);
    const client = await pool.connect();
    let transactionStarted = false;
    try {
      await client.query("BEGIN");
      transactionStarted = true;
      await client.query("SET LOCAL ROLE darkfinmo_connector_service");
      await client.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role: "authenticated" }),
      ]);
      const result = await action(client);
      await client.query("COMMIT");
      transactionStarted = false;
      return result;
    } catch (error) {
      if (transactionStarted) {
        try { await client.query("ROLLBACK"); } catch { /* Preserve original error. */ }
      }
      if (error?.code === "connector_store_invalid_input" || error?.code?.startsWith?.("github_oauth_")) throw error;
      const safe = new Error("Connector storage operation failed. Credential values were not returned.");
      safe.code = "connector_store_operation_failed";
      safe.statusCode = 503;
      throw safe;
    } finally {
      client.release();
    }
  }

  return Object.freeze({
    async withCredentialLock({ userId, resourceId, action } = {}) {
      const key = requireText(resourceId, "Credential lock resource", 160, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
      if (typeof action !== "function") throw invalid("A credential operation is required.");
      return withUser(userId, async (client) => {
        await client.query("SET LOCAL statement_timeout = '20000'");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
          "darkfinmo-credential:" + userId + ":" + key,
        ]);
        const scopedStore = Object.freeze({
          async getEncryptedSecret({ connectorId, resourceId, secretKind } = {}) {
            validateSecretKey(connectorId, resourceId, secretKind);
            const result = await client.query(
              "SELECT encrypted_record, expires_at, updated_at FROM public.user_connector_secrets " +
              "WHERE user_id = public.current_user_id() AND connector_id = $1 AND resource_id = $2 AND secret_kind = $3 LIMIT 1",
              [connectorId, resourceId, secretKind],
            );
            return result.rows[0] ?? null;
          },
          async putEncryptedSecret({ connectorId, resourceId, secretKind, encryptedRecord, expiresAt = null } = {}) {
            validateSecretKey(connectorId, resourceId, secretKind);
            const recordJson = requireSecretRecord(encryptedRecord);
            const expiry = expiresAt == null ? null : new Date(expiresAt);
            if (expiry && Number.isNaN(expiry.getTime())) throw invalid("Credential expiry is invalid.");
            const sql = [
              "INSERT INTO public.user_connector_secrets",
              "(user_id, connector_id, resource_id, secret_kind, encrypted_record, expires_at)",
              "VALUES (public.current_user_id(), $1, $2, $3, $4::jsonb, $5)",
              "ON CONFLICT (user_id, connector_id, resource_id, secret_kind)",
              "DO UPDATE SET encrypted_record = EXCLUDED.encrypted_record, expires_at = EXCLUDED.expires_at, updated_at = now()",
              "RETURNING id, connector_id, resource_id, secret_kind, expires_at, updated_at",
            ].join(" ");
            const result = await client.query(sql, [
              connectorId, resourceId, secretKind, recordJson, expiry?.toISOString() ?? null,
            ]);
            return result.rows[0] ?? null;
          },
          async appendAuditEvent({ connectorId, eventType, actionSummary, resourceRefs = [], taskRef = null } = {}) {
            requireConnector(connectorId);
            const allowed = new Set(["connect_started", "connect_completed", "connect_failed", "scope_updated",
              "disconnected", "accessed", "revoked", "credential_rotated", "approval_granted", "approval_used"]);
            if (!allowed.has(eventType)) throw invalid("Connector audit event type is invalid.");
            const summary = requireText(actionSummary, "Audit summary", 500);
            if (!Array.isArray(resourceRefs) || resourceRefs.length > 50) throw invalid("Audit resource references are invalid.");
            const task = taskRef == null ? null : requireText(taskRef, "Task reference", 160);
            const refsJson = JSON.stringify(resourceRefs);
            if (Buffer.byteLength(refsJson) > 8 * 1024) throw invalid("Audit resource references exceed their size limit.");
            const result = await client.query(
              "INSERT INTO public.user_connector_audit_events (user_id, connector_id, event_type, action_summary, resource_refs, task_ref) " +
              "VALUES (public.current_user_id(), $1, $2, $3, $4::jsonb, $5) RETURNING id, created_at",
              [connectorId, eventType, summary, refsJson, task],
            );
            return result.rows[0] ?? null;
          },
        });
        return action(scopedStore);
      });
    },

    async createOAuthState({ userId, stateHash, expiresAt, pkceVerifierRecord } = {}) {
      const hash = requireText(stateHash, "OAuth state digest", 64, STATE_HASH);
      const pkceRecordJson = requireSecretRecord(pkceVerifierRecord);
      const expiry = new Date(expiresAt);
      const current = now();
      if (Number.isNaN(expiry.getTime()) || expiry <= current || expiry.getTime() > current.getTime() + 10 * 60_000) {
        throw invalid("OAuth state expiry must be within ten minutes.");
      }
      return withUser(userId, async (client) => {
        const result = await client.query(
          "INSERT INTO public.user_connector_oauth_states (user_id, connector_id, state_hash, pkce_verifier_record, expires_at) " +
          "VALUES (public.current_user_id(), 'github', $1, $2::jsonb, $3) RETURNING id, expires_at",
          [hash, pkceRecordJson, expiry.toISOString()],
        );
        return result.rows[0] ?? null;
      });
    },

    async consumeOAuthState({ userId, stateHash } = {}) {
      const hash = requireText(stateHash, "OAuth state digest", 64, STATE_HASH);
      return withUser(userId, async (client) => {
        const result = await client.query(
          "UPDATE public.user_connector_oauth_states SET consumed_at = now() " +
          "WHERE user_id = public.current_user_id() AND connector_id = 'github' " +
          "AND state_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING id, pkce_verifier_record",
          [hash],
        );
        return result.rows[0] ?? null;
      });
    },

    async putEncryptedSecret({ userId, connectorId, resourceId, secretKind, encryptedRecord, expiresAt = null } = {}) {
      validateSecretKey(connectorId, resourceId, secretKind);
      const recordJson = requireSecretRecord(encryptedRecord);
      const expiry = expiresAt == null ? null : new Date(expiresAt);
      if (expiry && Number.isNaN(expiry.getTime())) throw invalid("Credential expiry is invalid.");
      return withUser(userId, async (client) => {
        const sql = [
          "INSERT INTO public.user_connector_secrets",
          "(user_id, connector_id, resource_id, secret_kind, encrypted_record, expires_at)",
          "VALUES (public.current_user_id(), $1, $2, $3, $4::jsonb, $5)",
          "ON CONFLICT (user_id, connector_id, resource_id, secret_kind)",
          "DO UPDATE SET encrypted_record = EXCLUDED.encrypted_record, expires_at = EXCLUDED.expires_at, updated_at = now()",
          "RETURNING id, connector_id, resource_id, secret_kind, expires_at, updated_at",
        ].join(" ");
        const result = await client.query(sql, [
          connectorId, resourceId, secretKind, recordJson, expiry?.toISOString() ?? null,
        ]);
        return result.rows[0] ?? null;
      });
    },

    async getEncryptedSecret({ userId, connectorId, resourceId, secretKind } = {}) {
      validateSecretKey(connectorId, resourceId, secretKind);
      return withUser(userId, async (client) => {
        const result = await client.query(
          "SELECT encrypted_record, expires_at, updated_at FROM public.user_connector_secrets " +
          "WHERE user_id = public.current_user_id() AND connector_id = $1 AND resource_id = $2 AND secret_kind = $3 LIMIT 1",
          [connectorId, resourceId, secretKind],
        );
        return result.rows[0] ?? null;
      });
    },

    async deleteEncryptedSecret({ userId, connectorId, resourceId, secretKind } = {}) {
      validateSecretKey(connectorId, resourceId, secretKind);
      return withUser(userId, async (client) => {
        const result = await client.query(
          "DELETE FROM public.user_connector_secrets WHERE user_id = public.current_user_id() " +
          "AND connector_id = $1 AND resource_id = $2 AND secret_kind = $3 RETURNING id",
          [connectorId, resourceId, secretKind],
        );
        return result.rowCount === 1;
      });
    },

    async upsertRepositoryGrant({ userId, githubUserId, repositoryId, owner, name, fullName } = {}) {
      const githubId = Number(githubUserId);
      const repoId = Number(repositoryId);
      if (!Number.isSafeInteger(githubId) || githubId < 1 || !Number.isSafeInteger(repoId) || repoId < 1) {
        throw invalid("GitHub and repository IDs must be positive safe integers.");
      }
      const safeOwner = requireText(owner, "Repository owner", 39, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/);
      const safeName = requireText(name, "Repository name", 100, /^[A-Za-z0-9_.-]+$/);
      const canonical = safeOwner + "/" + safeName;
      if (typeof fullName === "string" && fullName.toLowerCase() !== canonical.toLowerCase()) {
        throw invalid("Repository full name does not match owner and name.");
      }
      return withUser(userId, async (client) => {
        const sql = [
          "INSERT INTO public.user_connector_repository_grants",
          "(user_id, provider_account_id, repository_id, repository_owner, repository_name, repository_full_name)",
          "VALUES (public.current_user_id(), $1, $2, $3, $4, $5)",
          "ON CONFLICT (user_id, repository_id) DO UPDATE SET",
          "provider_account_id = EXCLUDED.provider_account_id, repository_owner = EXCLUDED.repository_owner,",
          "repository_name = EXCLUDED.repository_name, repository_full_name = EXCLUDED.repository_full_name,",
          "selected_at = now(), revoked_at = NULL, last_verified_at = now()",
          "RETURNING id, provider_account_id, repository_id, repository_full_name, selected_at, revoked_at, last_verified_at",
        ].join(" ");
        const result = await client.query(sql, [String(githubId), repoId, safeOwner, safeName, canonical]);
        return result.rows[0] ?? null;
      });
    },

    async listRepositoryGrants({ userId, includeRevoked = false } = {}) {
      if (typeof includeRevoked !== "boolean") throw invalid("includeRevoked must be boolean.");
      return withUser(userId, async (client) => {
        const result = await client.query(
          "SELECT id, provider_account_id, repository_id, repository_owner, repository_name, repository_full_name, " +
          "selected_at, revoked_at, last_verified_at FROM public.user_connector_repository_grants " +
          "WHERE user_id = public.current_user_id() AND ($1::boolean OR revoked_at IS NULL) " +
          "ORDER BY selected_at DESC LIMIT 100",
          [includeRevoked],
        );
        return result.rows;
      });
    },

    async assertRepositoryGrant({ userId, githubUserId, repositoryId, repositoryFullName } = {}) {
      const providerId = String(githubUserId);
      const repoId = Number(repositoryId);
      const fullName = requireText(repositoryFullName, "Repository full name", 140, /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/);
      if (!/^[1-9][0-9]{0,19}$/.test(providerId) || !Number.isSafeInteger(repoId) || repoId < 1) {
        throw invalid("GitHub account and repository identifiers are invalid.");
      }
      return withUser(userId, async (client) => {
        const result = await client.query(
          "SELECT id FROM public.user_connector_repository_grants " +
          "WHERE user_id = public.current_user_id() AND provider_account_id = $1 " +
          "AND repository_id = $2 AND lower(repository_full_name) = lower($3) " +
          "AND revoked_at IS NULL LIMIT 1",
          [providerId, repoId, fullName],
        );
        return result.rowCount === 1;
      });
    },

    async revokeRepositoryGrant({ userId, grantId } = {}) {
      const id = requireText(grantId, "Repository grant ID", 36, UUID);
      return withUser(userId, async (client) => {
        const result = await client.query(
          "UPDATE public.user_connector_repository_grants SET revoked_at = now() " +
          "WHERE user_id = public.current_user_id() AND id = $1::uuid AND revoked_at IS NULL RETURNING id",
          [id],
        );
        return result.rowCount === 1;
      });
    },

    async getConnectorReadiness({ userId } = {}) {
      return withUser(userId, async (client) => {
        const result = await client.query(
          "SELECT " +
          "to_regclass('public.user_connector_links') IS NOT NULL AS connector_links, " +
          "to_regclass('public.user_connector_audit_events') IS NOT NULL AS audit_events, " +
          "to_regclass('public.user_connector_secrets') IS NOT NULL AS encrypted_secrets, " +
          "to_regclass('public.user_connector_oauth_states') IS NOT NULL AS oauth_states, " +
          "to_regclass('public.user_connector_repository_grants') IS NOT NULL AS repository_grants",
        );
        const row = result.rows[0] ?? {};
        return Object.freeze({
          ready: row.connector_links === true && row.audit_events === true
            && row.encrypted_secrets === true && row.oauth_states === true
            && row.repository_grants === true,
          ...row,
        });
      });
    },

    async getConnectorLink({ userId, connectorId } = {}) {
      requireConnector(connectorId);
      return withUser(userId, async (client) => {
        const result = await client.query(
          "SELECT id, connector_id, connection_state, provider_account_id, provider_label, selected_resources, permission_summary, last_verified_at, revoked_at " +
          "FROM public.user_connector_links WHERE user_id = public.current_user_id() AND connector_id = $1 LIMIT 1",
          [connectorId],
        );
        return result.rows[0] ?? null;
      });
    },

    async upsertConnectorLink({ userId, connectorId, connectionState, providerAccountId, providerLabel,
      selectedResources = [], permissionSummary = {} } = {}) {
      requireConnector(connectorId);
      if (!["pending_installation", "connected_read_only", "revoked", "error"].includes(connectionState)) {
        throw invalid("Connector state is not allowed by this store.");
      }
      const safeAccountId = providerAccountId == null ? null : requireText(String(providerAccountId), "Provider account ID", 160);
      const safeLabel = providerLabel == null ? null : requireText(providerLabel, "Provider label", 160);
      if (!Array.isArray(selectedResources) || selectedResources.length > 50 ||
          !permissionSummary || typeof permissionSummary !== "object" || Array.isArray(permissionSummary)) {
        throw invalid("Connector metadata is invalid.");
      }
      const resourcesJson = JSON.stringify(selectedResources);
      const permissionsJson = JSON.stringify(permissionSummary);
      if (Buffer.byteLength(resourcesJson) > 16 * 1024 || Buffer.byteLength(permissionsJson) > 8 * 1024) {
        throw invalid("Connector metadata exceeds its storage limit.");
      }
      return withUser(userId, async (client) => {
        const sql = [
          "INSERT INTO public.user_connector_links",
          "(user_id, connector_id, connection_state, provider_account_id, provider_label, selected_resources, permission_summary, last_verified_at, revoked_at)",
          "VALUES (public.current_user_id(), $1, $2, $3, $4, $5::jsonb, $6::jsonb,",
          "CASE WHEN $2 = 'connected_read_only' THEN now() ELSE NULL END,",
          "CASE WHEN $2 = 'revoked' THEN now() ELSE NULL END)",
          "ON CONFLICT (user_id, connector_id) DO UPDATE SET",
          "connection_state = EXCLUDED.connection_state, provider_account_id = EXCLUDED.provider_account_id,",
          "provider_label = EXCLUDED.provider_label, selected_resources = EXCLUDED.selected_resources,",
          "permission_summary = EXCLUDED.permission_summary, updated_at = now(),",
          "last_verified_at = EXCLUDED.last_verified_at, revoked_at = EXCLUDED.revoked_at",
          "RETURNING id, connector_id, connection_state, provider_account_id, provider_label, selected_resources,",
          "permission_summary, created_at, updated_at, last_verified_at, revoked_at",
        ].join(" ");
        const result = await client.query(sql, [
          connectorId, connectionState, safeAccountId, safeLabel, resourcesJson, permissionsJson,
        ]);
        return result.rows[0] ?? null;
      });
    },

    async appendAuditEvent({ userId, connectorId, eventType, actionSummary, resourceRefs = [], taskRef = null } = {}) {
      requireConnector(connectorId);
      const allowed = new Set(["connect_started", "connect_completed", "connect_failed", "scope_updated",
        "disconnected", "accessed", "revoked", "credential_rotated", "approval_granted", "approval_used"]);
      if (!allowed.has(eventType)) throw invalid("Connector audit event type is invalid.");
      const summary = requireText(actionSummary, "Audit summary", 500);
      if (!Array.isArray(resourceRefs) || resourceRefs.length > 50) throw invalid("Audit resource references are invalid.");
      const task = taskRef == null ? null : requireText(taskRef, "Task reference", 160);
      const refsJson = JSON.stringify(resourceRefs);
      if (Buffer.byteLength(refsJson) > 8 * 1024) throw invalid("Audit resource references exceed their size limit.");
      return withUser(userId, async (client) => {
        const result = await client.query(
          "INSERT INTO public.user_connector_audit_events (user_id, connector_id, event_type, action_summary, resource_refs, task_ref) " +
          "VALUES (public.current_user_id(), $1, $2, $3, $4::jsonb, $5) RETURNING id, created_at",
          [connectorId, eventType, summary, refsJson, task],
        );
        return result.rows[0] ?? null;
      });
    },
  });
}
