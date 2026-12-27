const SERVICE_ROLE = "darkfinmo_entity_core_scheduler_service";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_AGENT_IDS = new Set(["commander","data-scout","quant-strategist","risk-auditor","ux-intelligence"]);

function reject(code, message) { const error = new Error(message); error.code = code; return error; }

/** Resolve the executor from PostgreSQL authenticated session identity, never from a caller label. */
export async function readEntityCoreSchedulerWorkerPrincipal(client) {
  if (!client || typeof client.query !== "function") throw new TypeError("A live PostgreSQL client is required to resolve scheduler identity.");
  const result = await client.query(
    "SELECT current_user AS effective_role, session_user AS login_role, " +
    "p.principal_id::text AS principal_id, p.agent_id, p.active, " +
    "r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls, r.rolreplication, r.rolinherit, " +
    "pg_has_role(session_user, 'darkfinmo_entity_core_scheduler_service', 'MEMBER') AS service_member, " +
    "EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid AND m.roleid=(SELECT oid FROM pg_roles WHERE rolname='darkfinmo_entity_core_scheduler_service') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option) AS service_membership_valid, " +
    "NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid AND m.roleid<>(SELECT oid FROM pg_roles WHERE rolname='darkfinmo_entity_core_scheduler_service')) AS no_extra_memberships, " +
    "COALESCE((SELECT pg_has_role(session_user, x.oid, 'MEMBER') FROM pg_roles x WHERE x.rolname='neondb_owner'),false) AS owner_member, " +
    "COALESCE((SELECT pg_has_role(session_user, x.oid, 'MEMBER') FROM pg_roles x WHERE x.rolname='neon_superuser'),false) AS elevated_owner_member " +
    "FROM pg_roles r JOIN public.entity_core_scheduler_worker_principals p ON p.login_role=r.rolname " +
    "WHERE r.rolname=session_user"
  );
  const row = result?.rows?.length === 1 ? result.rows[0] : null;
  if (!row) throw reject("worker_principal_unverified", "The PostgreSQL login session is not registered as an active Entity Core scheduler worker principal.");
  if (row.effective_role !== SERVICE_ROLE || typeof row.login_role !== "string" || !row.login_role
    || row.rolcanlogin !== true || row.rolsuper !== false || row.rolcreatedb !== false || row.rolcreaterole !== false
    || row.rolbypassrls !== false || row.rolreplication !== false || row.rolinherit !== false
    || row.service_member !== true || row.service_membership_valid !== true || row.no_extra_memberships !== true
    || row.owner_member !== false || row.elevated_owner_member !== false
    || row.active !== true || typeof row.principal_id !== "string" || !UUID.test(row.principal_id)
    || typeof row.agent_id !== "string" || !ALLOWED_AGENT_IDS.has(row.agent_id)) {
    throw reject("worker_principal_invalid", "The authenticated PostgreSQL session does not satisfy the restricted scheduler-principal contract.");
  }
  return Object.freeze({ principalId: row.principal_id.toLowerCase(), loginRole: row.login_role, agentId: row.agent_id });
}
