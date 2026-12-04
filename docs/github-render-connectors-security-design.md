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

## 4. GitHub — GitHub App user authorization, selected repositories, read-only first

Use a dedicated GitHub App, not a personal access token. DarkFinMo performs user-initiated repository work with a GitHub App user access token, not an installation access token. GitHub's security guidance explains that user access tokens are constrained by both the App's granted permissions and the user's own repository access; installation tokens are constrained by the App installation and can be broader than the signed-in user's access. The user's GitHub identity must therefore be verified for every connection and repository grant.

### Required App setup

Initial read-only permissions:
- Repository metadata: read.
- Contents: read.
- Pull requests: read.
- Checks: read, only for commit check-run diagnostics.
- Do not request Actions, Issues, Administration, organization, webhook-write, workflow, repository-write, pull-request-write or merge permissions unless a separately reviewed feature proves they are required.

Register a confidential GitHub App with a fixed HTTPS callback URL. Disable device flow and wildcard callback matching. Keep the client secret server-side only. A user must authorize the App and have it installed with access to the repositories they intend to use. The UI must allow explicit repository selection and must not silently use all accessible repositories.

### User authorization and token lifecycle

1. The signed-in DarkFinMo server creates a short-lived, single-use state nonce bound to the authenticated user and browser session. The callback URI is fixed in server configuration; never accept an arbitrary redirect target.
2. The browser redirects to GitHub's App user-authorization page. The user signs in to GitHub, authorizes the requested read-only App permissions, and selects/installs the App for the intended repositories through GitHub's own interface.
3. GitHub returns an authorization code and the state value to the fixed HTTPS callback. The server verifies state, expiry, one-time use and the active DarkFinMo session before exchanging the code using the server-held App client secret.
4. Server calls GET /user with the resulting user access token and stores the GitHub numeric user ID/login alongside the authenticated DarkFinMo owner. A mismatch or missing identity rejects the connection.
5. Store the access token and refresh token only as authenticated ciphertext in the server-side connector vault. Use the existing AES-256-GCM primitive only after a protected persistence adapter and key management are commissioned. Never store tokens in browser storage, conversation history, model context, URL parameters or ordinary application logs.
6. Store the selected repository IDs, owner/name and GitHub user ID in an owner-scoped grant. Enforce that grant on every request. The adapter also verifies GET /user, matches the expected GitHub numeric user ID, checks repository identity and requires permissions.pull === true.
7. The token resolver decrypts the current access token only in server memory for one bounded task. Refresh expired/near-expiry access tokens using the encrypted refresh token; persist the rotated token pair atomically. Never return a token to the browser. Revoke and clear local credentials on disconnect; provide a recovery path for GitHub revocation or expired refresh tokens.

### Read-only adapter implemented in the feature branch

github-app-adapter.mjs now provides a bounded user-token reader for repository metadata, branches, UTF-8 source files, pull requests and commit check runs. Its caller must provide two server-only functions:
- assertRepositoryGrant({ userId, githubUserId, repositoryId, repositoryFullName }), backed by persistent owner-scoped grant storage;
- resolveUserAccessToken({ userId, githubUserId }), backed by the encrypted token vault.

The adapter verifies /user before exposing a reader and checks the repository's identity and pull permission before reading repository data. It uses only fixed https://api.github.com GET requests, caps JSON responses at 1 MiB and source files at 256 KiB, rejects path traversal and binary/non-UTF-8 files, and exposes no write methods. Credentials are kept in the short-lived reader closure and are not stored by the adapter.

The adapter itself is deliberately read-only. The OAuth/state callback, encrypted token vault, owner-scoped grants, authenticated routes and Connections UI are implemented later in this feature branch. The live connection remains unavailable until the GitHub App is registered, production secrets and restricted database access are configured, migrations are deliberately applied to the target environment, and end-to-end tests pass.

GitHub documentation:
- Choosing permissions for a GitHub App: https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app
- GitHub App best practices: https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app
- Authenticating as a GitHub App user: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-with-a-github-app-on-behalf-of-a-user
- GitHub Apps and OAuth Apps: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps

### OAuth, repository selection and read-only routes added to the feature branch

- `github-app-oauth.mjs` implements the GitHub App web authorization flow with a fixed HTTPS callback, random state, PKCE S256 and `offline_access`. It stores a SHA-256 state digest plus an AES-256-GCM encrypted PKCE verifier and sets a signed Secure/HttpOnly/SameSite=Lax cookie bound to the DarkFinMo user.
- The callback validates the signed cookie, state, owner and expiry, consumes state once, decrypts PKCE server-side, exchanges the code and verifies `GET /user`. The callback URL and app return URL must share the same HTTPS origin. Access/refresh token pairs are encrypted with owner/resource-bound AES-GCM AAD. Near-expiry tokens are rotated server-side and the new pair is persisted immediately.
- Repository discovery uses the linked user token to list only installations available to that GitHub user and the repositories available through those installations. It requires the repository's `permissions.pull === true`, deduplicates repository IDs, caps discovery to 20 installations and 500 unique repositories, and surfaces truncation when a provider page contains more records than the bounded first page.
- Repository selection is an explicit per-DarkFinMo-account grant. The server enforces a 50-repository cap, persists the exact GitHub numeric user ID and repository ID/full name, updates sanitized connector metadata, and records append-only audit events. Selection can be revoked.
- `server.mjs` exposes authenticated OAuth start, callback, repository discovery, selection/revocation and selected-repository metadata/branches/source/PR/check reads. Every source/PR/check read re-validates the current account's repository grant and linked GitHub user before invoking the read-only adapter.
- `src/connections.tsx` launches OAuth and presents the user with an explicit selected-repository list. No repository is authorized merely because GitHub is connected.
- OAuth, repository-discovery, scope-limit, repository-grant and server-route test cases are included in `npm test`; these new suites have not been executed in this environment because a checkout/runner is unavailable. They are not reported as passing.

**Still required before enabling the connection:** a registered GitHub App with the four read-only permissions, its client ID/secret, exact callback URL, the separate OAuth state signing key, the AES-256-GCM vault key, and the restricted Neon connector login password/connection URL configured privately on Render. None of these values has been generated or saved by this change. Until supplied through those secure settings, the OAuth endpoint remains unavailable and the GitHub skill remains disabled.

### Coding skill execution policy

Read-only release:
- List only repositories explicitly selected by the user and authorized for the linked GitHub identity.
- Inspect branches, tree, README, configuration, source files, pull requests and commit check runs.
- Retrieve bounded UTF-8 file evidence, review diffs, explain failures and propose patches.
- Never read Actions secrets, repository secrets or environment values.

Write-enabled later release, only after separate permission expansion and approval:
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

GitHub App user-authorization configuration (server-side only):
- `DARKFINMO_GITHUB_APP_CLIENT_ID`
- `DARKFINMO_GITHUB_APP_CLIENT_SECRET`
- `DARKFINMO_GITHUB_APP_SLUG`
- `DARKFINMO_GITHUB_OAUTH_CALLBACK_URL` — fixed HTTPS callback URI; not a secret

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
- Register GitHub App with minimal read permissions and fixed HTTPS callback.
- Add signed state, user authorization-code exchange, GitHub user identity verification and selected-repository owner grants.
- Persist access/refresh token pairs only through the encrypted vault; refresh and revoke safely.
- Connect the user-token reader to authenticated repository/PR/check routes.
- Tests: cross-account isolation; state expiry/replay; user ID mismatch; repository grant bypass; token refresh/rotation; no secret leakage; rate limits and revoked access.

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
- The same module provides a versioned AES-256-GCM vault primitive: a 32-byte key ring, random 96-bit IV, authentication tag, ciphertext-only records, and additional authenticated data bound to the authenticated owner, connector ID, selected resource ID and key version. It can decrypt older records during a controlled key rotation while encrypting new records with the active key.
- Migration 0013 adds owner-scoped encrypted credential, single-use OAuth-state and selected-repository-grant tables. It creates a NOLOGIN/NOBYPASSRLS service role plus a dedicated login role, and the service role can read the Neon Auth owner context only after a verified subject is set transaction-locally.
- connector-postgres-store.mjs implements parameterized owner-scoped transactions, OAuth state create/consume, encrypted credential CRUD, repository grant selection/revocation, connector link upsert and append-only audit writes. It enters darkfinmo_connector_service on every transaction and sets request.jwt.claims from the already verified user ID; it never accepts plaintext credentials.
- OAuth state rows store only a SHA-256 state digest plus an AES-256-GCM encrypted PKCE verifier. State expiry is capped at ten minutes; consumption updates only an unconsumed, unexpired row owned by the verified account and returns the encrypted verifier to the server-side callback path once.
- Both migrations were applied together and inspected on a disposable Neon branch. Tables, RLS policies, role flags and Neon Auth subject resolution succeeded. That temporary branch was discarded; production main remains unchanged. The application DB URL must use darkfinmo_connector_login, not neondb_owner, and its password must be configured through the Neon console before backend use.

- **connector-security.test.mjs** covers cryptographic session verification, invalid claims/signatures, JWKS outages, encryption/decryption and tamper rejection. **connector-routes.test.mjs** covers the authenticated status gate. Both are included in npm test.
- **.env.example** documents the server-only Neon Auth variables. No production environment variables, credentials, database tables, provider app registrations or Render service settings have been changed.


- github-app-adapter.mjs and github-app-adapter.test.mjs implement a read-only GitHub App user-token repository adapter. `github-app-oauth.mjs`, `connector-postgres-store.mjs`, `server.mjs` and the Connections UI now connect OAuth, the encrypted token vault, exact repository grants and selected-repository metadata/branch/source/PR/check reads. The adapter tests cover user identity, repository pull permission, strict path/UTF-8/size limits and fail-closed account/grant checks. OAuth/repository tests are registered in npm test but have not run successfully under CI.
- The adapter uses the user's GitHub App access token rather than an installation token for user-initiated repository work. This aligns with GitHub's recommendation to use user access tokens when requests are made from user input, because the token is constrained by both the App and the user's own access.

Connector persistence — 3 December 2026: migration 0013 adds a dedicated darkfinmo_connector_login database login and darkfinmo_connector_service NOLOGIN/NOBYPASSRLS role. The app must connect using the dedicated login, then SET ROLE; its password is not created by the migration and must be set securely through Neon Console. The service role reads the Neon Auth user context only after the server sets verified JWT subject claims in a transaction. A disposable-branch test verified the tables, policies, role flags and current_user_id() resolution. The migration has not been applied to production.

The feature branch now contains both provider adapters, authenticated routes, explicit repository/service scopes, encrypted credential storage and audit writes. This is source integration, not production commissioning: production Neon still has no connector migrations applied, the restricted connector database login and vault keys have not been configured on Render, the GitHub App has not been registered, and neither provider has been exercised with a real provider credential. Keep both providers unavailable until those prerequisites and end-to-end verification are complete. Do not apply production migrations or change Render environment variables as part of this feature branch.

### Next required implementation sequence

1. Configure the restricted `darkfinmo_connector_login` password through Neon Console and set `DARKFINMO_CONNECTOR_DATABASE_URL` as a private Render environment variable. Also configure the 32-byte AES-256-GCM vault key and key version. Do not use `neondb_owner` for application requests.
2. Register the GitHub App with only Metadata, Contents, Pull requests and Checks read permissions. Configure its exact HTTPS callback, client ID/secret and an independent 32-byte state-cookie signing key as private Render environment variables. The callback and public app URL must share one origin.
3. Apply migrations 0012 and 0013 only to a deliberately selected environment after backup/review. The disposable Neon-branch test passed, but production schema is intentionally unchanged.
4. Run the real GitHub OAuth flow, verify account identity, select one repository, then exercise metadata/branches/source/PR/check reads and disconnect. Confirm cross-account isolation and refresh-token rotation.
5. Run the Render flow with a custom workspace-scoped key: verify workspace, select one service, exercise metadata/deploy/log reads and disconnect. Review the provider-side permissions manually; the API cannot prove a supplied custom key has no extra privileges.
6. Fix the GitHub Actions runner initialization issue, then require the complete typecheck, unit tests, build, built-server smoke and browser acceptance suites to pass before merging or enabling Entity Core connector skills. Keep repository writes, Render deploy/restart and all secret-reading operations disabled.


The current GitHub Actions failure state remains a separate release gate: both latest workflows failed before any runner steps executed, so no repository test, typecheck, build or browser result has been verified by CI. Keep the PR unmerged and Render production unchanged until that gate is cleared.

