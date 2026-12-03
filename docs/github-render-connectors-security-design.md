# GitHub and Render connector security design

**Status:** Design and readiness audit, 2 December 2026  
**Scope:** Product-side integrations for DarkFinMo. ChatGPT's own GitHub/Render connectors are separate and do not connect the deployed DarkFinMo product.

## 1. Current implementation status

The product has a chat-first Entity Core workspace and a read-only local source-code review skill. The GitHub repository and Render service skills are registered but deliberately unavailable:

- `general.github-repository-review` has no `readGithubRepository` handler.
- `general.render-service-diagnostics` has no `inspectRenderService` handler.
- The current Entity Core UI must show both as **Not connected**. Do not report either integration as connected or operational.

The existing account layer uses the Neon Auth client in the browser and accesses account-scoped records through the Neon Data API. It re-checks the current authenticated user around account reads/writes. The Node `server.mjs` currently exposes public research, health and market-data routes; it does not yet provide a general authenticated user-session middleware or a secure connector-secret vault. Its health response explicitly describes Neon auth/data API configuration as configured-but-not-E2E-verified, rather than authenticated production proof.

Therefore:
- Never accept GitHub personal access tokens, Render API keys, private keys or other credentials in a normal chat message.
- Never place connector credentials in browser IndexedDB, conversation history, local model context, query strings, source code, browser logs or public server responses.
- Do not add a GitHub or Render connection button that pretends to work before the backend path is commissioned.
- Do not add external write or deployment routes until authentication, tenant ownership, permission checks, auditing, approval and tests are in place.

## 2. Shared connector architecture

All external integrations must be mediated by the same connector service and common permission gate:

```
Entity Core conversation
        |
Intent and task planner
        |
Connector registry + per-user grants
        |
Authenticated connector API
        |
+--------------------------+
| GitHub App adapter       |
| Render API adapter       |
+--------------------------+
        |
Tool trace + evidence references
        |
Entity Core answer
```

Every connector invocation records the authenticated owner, conversation/task ID, connector ID, selected repository or Render workspace/service, action, permission scope, approval ID when required, result status, bounded output/evidence references and timestamps. Do not log authorization headers, private keys, Render API keys, installation access tokens or raw credential payloads.

Shared states:
- `not_configured`
- `pending_installation`
- `connected_read_only`
- `connected_write_pending_approval`
- `revoked`
- `error`

A status endpoint may return only the connection state, sanitized account/workspace/repository labels, permission summary and last verification time. It must never return token values, encrypted blobs, private keys, secret environment values or authorization headers.

## 3. Authentication and user isolation

Before connector work, add server-side authentication middleware for DarkFinMo's Neon Auth session:

1. Accept the current user's access JWT only through the Authorization header over HTTPS; never through query parameters or request JSON.
2. Validate signature, issuer, audience, expiration and required claims with the configured Neon Auth/JWKS trust configuration. Reject missing, expired or malformed sessions.
3. Derive the user ID from the verified token's subject claim. Never trust a `user_id` supplied by the browser.
4. Use the verified identity when reading or writing connector records. The Neon Data API already validates JWTs and exposes the subject as `auth.user_id()`; PostgreSQL RLS must enforce owner isolation as a second, database-level boundary.
5. Re-check active session identity around state-changing operations and invalidate cached connection context when the user signs out or switches accounts.
6. Apply CSRF/origin protection to cookie-authenticated callbacks, rate limits, request-size limits, same-site settings and strict audit logging.

Neon Data API reference: https://neon.com/docs/data-api/access-control and https://neon.com/docs/auth/authentication-flow

## 4. GitHub — GitHub App, selected repositories, read-only first

Use a dedicated GitHub App, not a classic personal access token. The installation is selected by the user and limited to the repositories they choose. The App's private key and App ID are server-side configuration only.

### Required App setup

Initial read-only permission proposal:
- Repository metadata: read.
- Contents: read.
- Pull requests: read.
- Commit statuses/checks and Actions metadata: read only as needed for CI diagnostics.
- Issues: read only if the user asks to inspect issues or comments.
- No repository administration, Actions secrets, organization administration, webhook write, workflow write, contents write, pull-request write or merge permission in the initial App grant.

If a feature does not need a permission, do not request it. The user must explicitly choose the installation scope and selected repositories. Keep organization-wide installation disabled by default where selected-repository installation is available.

### Backend installation and token flow

1. DarkFinMo creates a short-lived, single-use, signed state nonce bound to the authenticated user and browser session.
2. Browser navigates to the configured GitHub App installation URL. The user selects the account and repositories on GitHub's own site.
3. GitHub returns an installation ID and signed state to the callback route.
4. Server verifies the state nonce, active user session and installation identity using a GitHub App JWT. The installation ID is metadata, not a bearer credential.
5. Store the installation ID, selected repository IDs, connection owner and minimal metadata in a private Neon table protected by RLS. Do not store an installation token.
6. For each request, server creates a short-lived installation access token and scopes it to the selected repository IDs and only the required permissions. Cache it server-side only for less than its one-hour maximum lifetime; discard on expiry or revocation.
7. Server enforces the stored selection again before every repository request; model prompts cannot broaden it.

GitHub documentation:
- GitHub Apps and OAuth Apps: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps
- Permission selection: https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app
- Installation token generation: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app

### Coding skill execution policy

Read-only release:
- List repositories selected by the user.
- Inspect branches, tree, README, configuration, source files, pull requests, issue threads and CI checks.
- Retrieve exact file/line evidence, review diffs, explain failures and propose patches.
- Never read Actions secrets or repository secrets.

Write-enabled later release, only after a separate permission expansion and approval:
- Create a feature branch.
- Commit a scoped set of file changes.
- Open a pull request.
- Never write directly to the protected default branch.
- Never merge without explicit user approval and all required checks passing.
- Do not enable workflow dispatch, workflow-file changes, repository settings or secret operations by default.

## 5. Render — workspace-scoped API key, encrypted server-side

Render requires an API key. Fine-grained keys are scoped to a single workspace, but do **not** select the broad `Read only` preset for an AI connector. That preset grants Read access to every applicable resource and can expose service environment variables, secret files, workflow secrets, environment-group secret values, Postgres credentials and backups, and Key Value credentials. Instead, create a custom key: select the exact workspace, choose `Clear all`, then grant only service metadata/configuration read, deployment metadata read, and the minimum Monitoring reads (service events, metrics and logs) needed for the selected service. Leave every secret-bearing permission disabled. If the effective permission set cannot exclude secrets and backups, do not connect the workspace. Do not ask the user to paste the key into chat or a model-visible text field; collect it only through a dedicated server endpoint with secret-safe handling.

### Credential storage

A production credential vault is a prerequisite:
- API key is entered through a dedicated secret-entry endpoint that does not echo or log the value.
- Server validates it with a minimal read-only API request.
- Server encrypts it using authenticated encryption such as AES-256-GCM with a separate 32-byte key held only in a protected Render environment variable/secret store.
- Store only ciphertext, IV, authentication tag, key version, workspace ID, owner ID, permission summary and creation/verification timestamps in a user-owned Neon table protected by RLS.
- Never return the encrypted credential or decrypted key to the browser.
- Decrypt only inside the server-side Render adapter for a single outbound request; redact headers and request bodies in errors and logs.
- Provide explicit disconnect/delete and key-rotation controls. A user can revoke the key in Render at any time.

The encryption key is a separate server secret; it must not be the Render API key itself. Do not implement a fallback to plaintext storage or browser-only storage. If the vault key is missing, connection remains unavailable.

### Initial Render permissions

Read only:
- List services in the selected workspace.
- Read service metadata and linked repository/branch.
- Read deploy history and deploy state.
- Read logs and available metrics for selected service IDs.
- Read service health/version endpoints only when the service URL is user-selected/verified.

Explicitly denied:
- Service environment-variable and secret-file reads.
- Workflow environment-variable and secret-file reads.
- Environment-group variable and secret-file value reads.
- Postgres connection credentials, exports and backups.
- Key Value connection URLs and credentials.
- Sandbox credential settings and execution access.
- Deploy, restart, suspend, resume, rollback, resource creation/deletion.
- Service settings, domains, plan changes and environment writes.
- Key management, other workspaces and other account resources.

A separate approved staging-deploy phase may add only the required deploy permission. Each deploy approval must state the exact Render service, source commit, branch, build/test status and expected side effect. A successful API response is not sufficient: verify the live deploy ID, commit and health/version result before reporting success.

Render documentation:
- Scoped API keys and permissions: https://render.com/docs/api-keys
- Authentication: https://api-docs.render.com/reference/authentication
- API resource coverage: https://render.com/docs/api

## 6. Required server configuration

GitHub App configuration (server-side secrets only):
- `DARKFINMO_GITHUB_APP_ID`
- `DARKFINMO_GITHUB_APP_SLUG`
- `DARKFINMO_GITHUB_APP_PRIVATE_KEY`

Render credential vault:
- `DARKFINMO_CONNECTOR_ENCRYPTION_KEY` — a randomly generated 32-byte key, encoded for transport; do not reuse a Render API key.

Neon configuration:
- Existing Auth/Data API URLs and private table grants/RLS.
- Connector tables and migrations must be applied and catalogue-verified before enabling the UI.

Missing any required item keeps the related skill `not_configured`. Configuration status is safe to disclose; values are never returned to the browser.

## 7. Database records

Proposed tables (names are illustrative until the migration review):
- `user_connector_links`: owner ID, connector ID, connection state, provider account/workspace ID, selected resource IDs, permission summary, metadata, verified/revoked timestamps.
- `user_connector_secrets`: owner ID, connector ID, ciphertext, IV, authentication tag, key version, created/rotated timestamp. RLS prevents direct browser SELECT. Server-side service permissions are restricted to the connector vault.
- `connector_audit_events`: append-only owner-scoped events for connect/disconnect, scope changes and connector actions; no raw credential fields.
- `connector_approvals`: user ID, task ID, exact action, exact resource IDs, exact commit or deploy ID if applicable, input hash, granted/used/expired timestamp.

All user-owned rows need RLS and correct grants. All changes to a connection's scope require a fresh user confirmation. Disconnect invalidates cached GitHub tokens and Render adapter contexts.

## 8. Implementation stages and exit criteria

### A. Authenticated connector foundation
- Add server-side session verification and per-user connector registry.
- Add status, connect intent, callback and disconnect routes.
- Add RLS tables and account-export coverage.
- Tests: missing/invalid/expired JWT; account switch; cross-account read/write denied; CSRF/state replay denied; no secret leakage to client or logs.

### B. GitHub read-only
- Register GitHub App, selected-repo install flow, installation verification and token minting.
- Add repository list and source/PR/checks read adapters.
- Tests: repository selection cannot be bypassed; token permission and TTL checked; secrets never returned; rate limit and revoked-installation behavior.

### C. Render read-only
- Commission encrypted credential vault; connect one workspace-scoped read-only key.
- Add service list, deploy history, logs and health adapters.
- Tests: ciphertext at rest; invalid/rotated/revoked key; workspace scoping; no env secret reads; API error redaction.

### D. Approved write operations
- GitHub branch and PR creation with separate approval; Render staging deployment with separate approval.
- Tests: unapproved write rejected; approval cannot be replayed with different input hash; default branch write/merge blocked; production deploy cannot bypass required CI checks; cancellation and audit trail verified.

### E. Production enablement
- Set required server secrets in Render through the protected settings interface.
- Deploy a tested commit after all required CI and browser checks pass.
- Connect only the user's selected resources; perform a read-only smoke test before enabling any write grant.

## 9. Current deployment-specific blocker

The current Render service is configured to deploy from a GitLab mirror and has auto-deploy disabled. The GitHub repository and Render service are not connected through the DarkFinMo product merely because the source code itself lives on GitHub or the app is hosted on Render. A future connection flow must distinguish:
- GitHub account/repository access used by the coding skill;
- the source repository/build settings used by Render for deploying DarkFinMo itself;
- a user's Render workspace connection used to inspect or deploy a different service.

They are different permissions and must not be conflated.

**Release rule:** the GitHub and Render skills remain unavailable until their real server-side handlers, secret handling, authenticated ownership, RLS, audit trail, tests and user-visible approval states exist.

## 10. Implementation checkpoint — 3 December 2026

A limited connector-security foundation is now implemented on the DarkFinMo V2 feature branch:

- **connector-security.mjs** verifies Neon Managed Auth EdDSA JWTs against the server-configured HTTPS JWKS URL, checks issuer, expiry, not-before and issue-time claims, and checks the audience against the configured Auth origin/base URL when an audience claim is present. JWKS keys are cached for five minutes; an unknown key triggers one refresh. Tokens are accepted only from a bounded Authorization: Bearer header.
- JWKS retrieval has a five-second timeout and fails as a retryable service error when Neon is unavailable. Invalid or expired tokens are rejected. The verifier derives the owner identity only from the verified sub claim.
- **GET /api/v1/connectors/status** requires that verifier. It returns only a verified/not-verified result, expiry timestamp and sanitized connector states. It does not return a user ID, token, secret, encrypted payload or credentials. Both providers currently return not_configured; all external writes remain disabled.
- The same module provides a versioned AES-256-GCM vault primitive: a 32-byte key ring, random 96-bit IV, authentication tag, ciphertext-only records, and additional authenticated data bound to the authenticated owner, connector ID, selected resource ID and key version. It can decrypt older records during a controlled key rotation while encrypting new records with the active key. It is not yet connected to database persistence or a credential-entry route.
- **connector-security.test.mjs** covers cryptographic session verification, invalid claims/signatures, JWKS outages, encryption/decryption and tamper rejection. **connector-routes.test.mjs** covers the authenticated status gate. Both are included in npm test.
- **.env.example** documents the server-only Neon Auth variables. No production environment variables, credentials, database tables, provider app registrations or Render service settings have been changed.

This does **not** complete implementation stage A. The endpoint is not yet connected to the UI or a per-user connector registry. No connector tables exist in the live database, and the encrypted vault is not yet wired to storage. GitHub App installation/OAuth and the Render read-only key flow remain disabled. Do not report either provider as connected.

### Next required implementation sequence

1. Add account-owned connector metadata, encrypted-secret and append-only audit tables with RLS, grants and cross-account isolation tests. Do not expose encrypted secrets to the browser.
2. Add server-side persistence through the authenticated Neon Data API/RLS path and make the vault the only read/write path for secret rows.
3. Add a real GitHub App selected-repository installation callback and read-only repository/PR/checks adapter.
4. Add the Render workspace-scoped read-only key flow only after vault persistence is deployed and tested.
5. Connect the UI status and skill handlers to these APIs; only then change the skills from unavailable to connected.

The current GitHub Actions failure state remains a separate release gate: both latest workflows failed before any runner steps executed, so no repository test, typecheck, build or browser result has been verified by CI. Keep the PR unmerged and Render production unchanged until that gate is cleared.

