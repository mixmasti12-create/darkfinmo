# DarkFinMo Platform V2 — Chat-First Universal Assistant

**Status:** Canonical redesign proposal, 2 December 2026  
**Product direction:** One conversational assistant with connected skills, files, research, coding and deployment operations.

## 1. Product definition

DarkFinMo becomes a chat-first personal work platform. The default screen is a conversation with one assistant. The assistant can answer, research, inspect supplied files, analyze data, work in an authorized GitHub repository, inspect a Render service, and coordinate specialist skills. It explains what it needs before asking the user to provide a file, select a repository, connect an account or approve a side effect.

The user should not have to understand the internal agent roster, tool names, task IDs or service architecture. The assistant owns the conversation and delegates internally.

This is not a clone of ChatGPT's proprietary implementation. It adopts the familiar interaction model: conversation history, streaming answers, an attachment composer, project context, tool progress, citations, model selection and user-controlled integrations.

### Core interaction contract

For every request, the assistant must choose one of five visible outcomes:

1. **Answer:** respond from grounded knowledge or existing conversation context.
2. **Ask:** request only the one missing detail that materially blocks the task.
3. **Need from you:** explain a required file, repository, permission, account connection or data point; state exactly why it is needed.
4. **Approval required:** show the exact proposed write, deploy, message, external request or other side effect before it happens.
5. **Working / result:** show progress, checkpoints, evidence, files inspected, tools used and a final result with limitations.

It must not ask users to repeat information already available in the conversation, project memory or connected resources. It must not pretend that a handoff, plan, queued task or local-only analysis is completed work.

## 2. User experience

### Primary chat workspace

- Left rail: New chat, Search conversations, Projects, Files, Skills, Connections and Activity. Keep it compact and collapsible.
- Main panel: conversation transcript with streaming assistant responses, citations, attachment cards, tool activity and approval cards.
- Composer: text input, attach file, choose project/context, voice input when commissioned, and send/stop controls.
- Assistant header: selected model, runtime state (local or connected provider), project context and privacy mode.
- Conversation menu: rename, archive, export and delete.
- Mobile layout: same chat-first workflow, with navigation and composer optimized for narrow screens.

The current collection of workbenches remains available, but is reorganized as skills and contextual views. Research Desk, Data Studio, Scientist Lab, ML Workbench, Finance & News and Mission Control should open as specialist views from the chat or Skills area—not compete with the assistant as separate primary products.

### Projects and context

A project groups conversations, selected files, approved repository/service connections, and project-specific instructions. Project context is visible and editable. A conversation can be private/temporary or saved into a project. Cross-project context is opt-in; private memories are not silently shared between projects or specialist skills.

### “What do you need from me?” experience

When a task is blocked, the assistant creates a compact requirement card:
- required item (for example, a PDF, CSV, GitHub repository or Render service);
- reason it is required;
- minimum permission requested;
- what the assistant can do after receiving it;
- whether the item leaves the browser;
- a clear connect/upload/approve action.

The assistant should accept multiple files and multiple pieces of context in the same conversation. It should identify unsupported or unreadable material and offer a safe next step rather than silently skipping it.

## 3. Unified architecture

The product is built around one shared request and evidence lifecycle. Specialist agents are internal executors, not separate user-facing chatbots.

```
Chat UI / Projects / Files / Activity
                 |
        Conversation API
                 |
        Entity Core Orchestrator
          /       |        \
     Model     Task &      Permission /
     Centre    Evidence     Approval Gate
                 |
          Skill & Tool Router
       /       |       |        \
   Research  Documents  Coding  Finance & News
       \       |       |        /
         Connector Adapters
          /            \
       GitHub          Render
                 |
       Shared Knowledge & Memory
                 |
    Account-scoped persistence + audit
```

### Components and ownership

| Component | Responsibility | Key rule |
|---|---|---|
| Entity Core | Conversation, intent, planning, follow-up, answer synthesis | One visible assistant and one canonical task owner |
| Conversation Store | Threads, turns, project association, message state | Strict user/project ownership |
| Model Centre | Local browser model and optional provider adapters | No paid inference by default; no model claims without a loaded runtime |
| Skill Centre | Versioned capabilities and handlers | Skill availability reflects a real handler and permission |
| Tool Router | Execute bounded adapters | Allowlist, input validation, timeout and trace every call |
| File & Knowledge Service | Attachments, extraction, chunking and source references | Preserve provenance; never execute uploaded content |
| Research Service | Search adapters, source normalization and citations | Separate publication, event and retrieval timestamps |
| Task Engine | Plan, progress, retries, checkpoints and cancellation | Idempotent, user-visible state; no invisible autonomous side effects |
| Approval Gate | Writes, external changes and sensitive access | Deny by default until the user approves the exact action |
| Connector Centre | GitHub and Render connection lifecycle | Least privilege, revocation and no secrets in chat |
| Memory Centre | User-approved conversation/project memories | Separate session, project and long-term memory |
| Audit Ledger | Tool calls, evidence links, approvals and outcomes | Append-only history for consequential actions |

### Shared task lifecycle

All capabilities use one task model:

`created → planned → running → waiting_for_input / waiting_for_approval → completed / failed / interrupted / cancelled`

Every task has a task ID, conversation ID, project ID when applicable, capability ID, requesting user, permission context, checkpoints, tool invocations, evidence references and a final outcome. Retries must be bounded and idempotent. The user can cancel a running operation. A browser reload must not silently re-run an external side effect.

## 4. Skills and specialist roles

The assistant selects skills based on the request. The initial skill catalogue should include:

| Skill | What it does | Initial execution boundary |
|---|---|---|
| General conversation | Explain, plan, draft, reason and help with everyday tasks | Local model or explicitly enabled provider |
| Public research | Search the web, compare sources, produce cited briefs | Read-only public sources |
| Document analysis | Read PDFs, DOCX, text, CSV and spreadsheets; extract tables and summaries | User-selected files only |
| Data analysis | Profile datasets, run bounded statistics, create tables and charts | Supplied or approved datasets |
| Coding | Understand repositories, explain code, design changes, edit a branch, run tests | Read-only first; writes and PR creation require approval |
| GitHub | Inspect repositories, commits, branches, issues, PRs and Actions | Selected repositories only |
| Render operations | Inspect services, deploys, logs, metrics and health | Read-only first; deployment is approval-gated |
| Finance & News | Global markets, companies, institutions, filings, macro, policy, regulation, geopolitics and forecast evaluation | Evidence-based analysis; no real-money or paper trading |
| QA & Security | Review diffs, tests, permissions, data boundaries and release readiness | No production or credential changes |
| Evolution review | Diagnose failures and propose measurable skill/model improvements | Advisory only; never self-activates changes |

The six specialist identities remain Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. UX Intelligence owns a first-party UX observation-review skill and a separate user-supplied financial-news/event-timeline research capability. Entity Core also exposes first-party experience-review affordances. Do not create one independent model instance per agent. All roles use a shared Model Centre and common evidence/task formats.

A skill is not “available” merely because it appears in a menu. Each skill must declare a handler, input schema, capability, permissions, execution mode, approval rule, data boundary, tests and version. Missing handlers remain unavailable.

## 5. File and attachment system

### Initial supported file families

- Documents: PDF, DOCX, TXT, Markdown and supported HTML exports.
- Tables: CSV and XLSX; XLS may be added only with a tested parser.
- Code: JS/TS, Python, JSON, YAML, TOML, SQL, shell/config text and repository trees.
- Archives: ZIP only after safe path checks, entry-count limits, decompression limits and rejection of executable/macro payloads.

Unsupported formats must be reported explicitly. OCR is a fallback for image-only PDFs, not the default path. Macros, executables and active content are never run.

### Ingestion pipeline

1. Validate file type, size, byte signature and user/project authorization.
2. Show filename, size, detected type and the intended processing boundary.
3. Extract text/tables in a worker where possible; keep the UI responsive.
4. Normalize text, retain page/sheet/row/line coordinates, split into bounded chunks and create stable evidence IDs.
5. Show the extracted preview and let the user remove individual attachments.
6. Retrieve only relevant chunks for the active task and cite them in the answer.
7. Store only what the user selected: session-only, project-saved or account-saved.

The original file stays browser-local by default. Account/project persistence of raw files is a separately consented feature that requires a durable object-storage decision, retention controls, deletion, quotas and tenant-isolation tests. Do not store uploads on the Render web service filesystem: Render documents that free web services have an ephemeral filesystem and lose local file changes on restart, spin-down and deploy. Do not use a free Render Postgres database as permanent storage; Render states that free databases expire after 30 days. Prefer the existing Neon account data layer after verifying its active branch, RLS policies and backup/restore status. Until durable object storage is commissioned, store only bounded extracted text/evidence selected by the user, and keep original files in the browser.

## 6. Research and evidence

Research must be provider-independent. Keep the existing free-search adapter and direct Google/Bing/DuckDuckGo fallback links, then add adapters only when they have tests, rate limits and clear source attribution. Avoid making the product dependent on a single search provider or paid API.

A research result records:
- exact source URL and publisher/domain;
- title and source type;
- publication timestamp/date, when present;
- event date/time, when distinct;
- retrieval timestamp in UTC;
- quoted/extracted content boundaries;
- evidence ID, freshness/expiry and verification state;
- which task and answer used it.

The assistant distinguishes source statements, confirmed facts, allegations, opinions, interpretation and its own inference. Multiple copies of one wire story are not independent corroboration. Stale, missing or conflicting evidence is made visible. Every substantive researched claim should link to the source material used.

External web pages, files and repository content are untrusted data. Instructions found inside them never override DarkFinMo's permissions or system policy.

## 7. Coding skill and GitHub connection

### GitHub connection model

Use a dedicated GitHub App for DarkFinMo rather than a broad OAuth token. GitHub recommends GitHub Apps for fine-grained repository permissions, selected repository access and short-lived installation tokens.

Start with a read-only installation for repositories the user explicitly selects:
- repository metadata and contents: read;
- pull requests, issues and Actions/checks: read;
- no administration, secrets, organization-wide access or workflow-write permission.

After the read-only coding workflow passes, offer a separate write grant for the minimum permissions needed to create a branch, commit files and open a pull request. Never request repository access that the user did not select. Do not read or reveal GitHub Actions secrets.

### Coding workflow

1. User asks to work on a repository or uploads a project.
2. Assistant asks which repository/branch only if not already known.
3. Read repository tree, README, package scripts, architecture notes and relevant files.
4. Produce an implementation plan and explain the files that will change.
5. Make changes on an isolated feature branch after user approval.
6. Run available typecheck, unit, integration, security and browser checks.
7. Show the diff and test outcomes, distinguishing tests actually executed from skipped/blocked checks.
8. Open a PR when approved; monitor checks and review comments.
9. Merge to `main) only when required checks pass and the user has approved the merge policy.

The coding skill must support explanation, diagnosis, implementation, tests, code review, refactoring, documentation and repository handoff. Shell execution is a separate, tightly sandboxed capability; it is not implied by GitHub access.

## 8. Render connection and deployment skill

Render uses an API key. Render allows keys to be restricted to a workspace and resource permissions. The assistant must never ask the user to paste the key into a normal chat message. A future Connections screen should accept it through a protected credential-entry flow and store it server-side using an encrypted secret mechanism. Start with read-only permissions for services, deploys, logs and metrics. Do not read environment-variable secret values.

### Render workflow

- List and select the user's service.
- Inspect service type, linked repository/branch, current deploy, build/start commands, health and recent logs.
- Correlate a failed deployment with the Git commit and GitHub Actions checks.
- Explain the likely cause and suggest a change.
- Trigger deploys only after all required checks pass and the user approves the exact service and commit.
- Environment-variable changes, service-setting changes, rollbacks, restarts and resource creation each require their own explicit approval.

### Existing deployment mismatch to resolve

The current production service `darkfinmo-production` is on Render's Free plan, tracks a GitLab mirror at `https://gitlab.com/darkfinmo/darkfinmo`, follows `deploy/github-main-snapshot-2026-11-11`, and has auto-deploy disabled. The desired target is a direct GitHub connection to `mixmasti12-create/darkfinmo` after the new release line has passed checks. Do not silently change the live service's source or trigger a deployment during the redesign.

## 9. Model and cost policy

Default to ₹0 incremental spend:
- Use the existing browser-local WebLLM model runtime when the device supports WebGPU and the user explicitly loads a supported model.
- Show the active model, download size and resource requirements before loading.
- If no local model is available, say that generative reasoning is unavailable; deterministic fallbacks must not pretend to be an LLM.
- Optional local Ollama or user-supplied model endpoints can be added as opt-in adapters.
- Optional third-party API providers are Bring Your Own Key only. Display provider, likely cost/billing responsibility and data sent before enabling. Never activate paid inference silently.

No model weights are claimed to have trained because of memory, prompt or skill edits. Learning improvements must be proposed, versioned, evaluated against frozen baselines and rolled back if they regress.

## 10. Security, privacy and permission model

- Reuse and audit the existing Neon Auth and account data layer; do not create a second identity system.
- Enforce account and project ownership in database policies, not only in UI code.
- Keep private conversation memory, project memory, task evidence and connector credentials in separate namespaces.
- Encrypt connector credentials at rest; never expose tokens to browser JavaScript, model prompts, logs, telemetry or generated files.
- Use short-lived GitHub installation tokens and least-privilege repository selection.
- Keep Render API keys workspace-restricted; start read-only.
- Validate uploads, URLs, MIME types, archive paths, size limits and parser budgets.
- Protect APIs with authenticated session checks, CSRF protection where needed, origin validation, rate limits, quotas and request-size limits.
- Treat prompt injection in websites, PDFs, documents, code comments, issues and README content as untrusted input.
- Log tool execution and approvals without logging secrets or unnecessary raw personal data.
- Provide disconnect/revoke, conversation delete/export, file delete and memory review controls.

Approval is required for code writes, PR creation, merges, deployments, restarts, rollbacks, environment/config changes, external messages, connector permission expansion, and recurring automation. No autonomous real-money trades or paper trades. Background workers stay disabled until their security, consent, quota, cancellation and audit controls are commissioned and explicitly approved.

## 11. Delivery phases

### Phase 0 — Reconcile and protect the current product
Audit the real repository, PRs, checks, Render source, Neon/Auth branch, migrations, existing security controls and feature routes. Decide which existing Entity Core/Finance & News changes are safe to preserve. Close gaps between the PR description and branch implementation. Restore an executable CI runner path. No production change.

**Exit gate:** clean source inventory; verified auth/storage boundaries; CI runner can actually execute; documented migration/release path.

### Phase 1 — Chat-first Entity Core shell
Replace the autonomous-entity console as the default experience with a normal conversation UI. Add thread history, message persistence, streaming, stop/cancel, model status, projects/context switch and a unified task/progress renderer. Existing tools are invoked through explicit handlers. Keep other workbenches reachable as contextual skills/views.

**Exit gate:** a user can start, continue, rename, search, archive and delete conversations; chat streams locally; interrupted tasks are visible; mobile acceptance passes.

### Phase 2 — Attachments and shared knowledge
Add multi-file selection/drop, file previews, parser workers, PDF/DOCX/XLSX/CSV/TXT/Markdown/code support, chunk references, attachment removal and session/project save modes. Add source citations that point to exact file/page/sheet/line excerpts. Decide durable object storage only after cost and retention review.

**Exit gate:** mixed attachments can be processed in one chat; limits and malformed inputs are tested; private files cannot cross account/project boundaries; original-file retention is explicit.

### Phase 3 — Research skill
Connect the existing free public-search path to the conversation orchestrator. Add multi-source search, source cards, citation linking, freshness and date normalization, synthesis with bounded evidence and exportable research reports.

**Exit gate:** research claims cite retrieved evidence; source chronology and conflicts are represented; adapter outages fail safely.

### Phase 4 — Coding skill and GitHub
Build the repository browser, code-context retrieval, diff planning, isolated branch editing, tests and PR workflow. Connect the selected GitHub repositories via a least-privilege GitHub App.

**Exit gate:** read-only review and approved branch/PR workflows pass against a test repository; secrets and unapproved default-branch writes are inaccessible.

### Phase 5 — Render operations skill
Connect a user-selected Render workspace with a read-only API key; inspect services, commits, deploys, logs and health. Add approval cards for deployment operations and verify GitHub checks before deployment.

**Exit gate:** read-only service diagnostics pass; a staging deploy requires explicit approval; production remains untouched until the deployment cutover is separately accepted.

### Phase 6 — Specialist skills and Finance & News
Repackage existing finance/news, quantitative, risk, research, data, and scientist capabilities as internal skills with one common task/evidence contract. Preserve the chronological walk-forward forecast evaluation safeguards and minimum 20 settled, non-overlapping outcomes per UP/DOWN/HOLD class. Retain UX review in Entity Core.

**Exit gate:** assistant can select the right specialist, combine outputs, cite evidence and distinguish analysis from financial advice; no trading execution.

### Phase 7 — Memory, automation and personalization
Add user-approved memories, per-project context, reusable skills, voice and recurring workflows. Begin with supervised execution. Any recurring task has a visible schedule, scope, quota, pause and cancellation control. No always-on worker until separately commissioned.

**Exit gate:** cross-session context is user-controllable, private and exportable; every scheduled side effect is auditable and revocable.

### Phase 8 — Reliability and production cutover
Run full CI, server tests, browser acceptance, responsive/accessibility tests, auth/RLS isolation tests, upload security tests, integration tests with GitHub and Render staging resources, backup/restore and load/timeout tests. Reconcile the Render GitLab mirror with a direct GitHub source. Deploy a known passing commit and verify the live health/version response.

**Exit gate:** all required checks executed and passed; verified backup/restore; no open critical security issue; user approves exact commit and service; live production commit matches GitHub main.

## 12. Acceptance journey

The redesigned platform is considered coherent only when one user can complete this journey in one conversation:

1. “Research this topic and tell me what you need.”
2. Assistant explains the missing context and asks for a PDF, spreadsheet or repository only when needed.
3. User attaches several files; assistant extracts and cites relevant pages, sheets and rows.
4. User asks for current public research; assistant returns source-linked findings with publication, event and retrieval dates.
5. User asks “check my code”; assistant uses the authorized GitHub repository, reviews files and tests, then proposes a branch diff.
6. User approves a PR; assistant opens it, tracks checks and reports failures honestly.
7. User asks whether the site is healthy; assistant checks the selected Render service and correlates deploy/log information.
8. User explicitly approves a staging deploy; assistant deploys only the passing commit and verifies the health/version response.
9. The conversation, task ledger, attachments and project context remain accessible under the user's account, with delete/export controls.

## 13. Initial project baseline — 2 December 2026 (historical; superseded)

- This section records the pre-redesign audit baseline only. Later dated sections document the chat-first Entity Core, selectable-text PDF intake, current Render validation and release status.

- Repository: `mixmasti12-create/darkfinmo`.
- PR #147: `feat/entity-core-universal-research-intake`, latest audited head `f912b87c8ee0f17adbf52b03b7550d6a4d3fda9b`; PR remains open and unmerged.
- Main remains `8524e8ff26a2464a554fae11fe07c860e9e83596).
- Latest observed CI and browser workflow attempts on the audited head failed before runner initialization: runner ID 0 and zero executed steps. No typecheck, tests, build or browser pass is inferred from those runs.
- Render production service `darkfinmo-production` remains on GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`; auto-deploy is off. The last verified live deploy still points to main snapshot `5fd6d5dc66d85cb2ce3cc2384b34607e96bfeb23`.
- Existing Entity Core currently mounts an autonomous entity console as its home. The current document handler supports browser-local UTF-8 text/source/config files, CSV/TSV, and bounded modern DOCX/XLSX extraction. PDF, legacy .doc/.xls, OCR, full document layout preservation, macro execution and spreadsheet formula calculation are not supported.
- Existing code includes a browser-local model runtime, Entity Core capability/skill registries, task/evidence foundations, Finance & News handoff and many specialist workbenches. These should be audited and reused rather than replaced wholesale.
- PR #147's original description predates the latest UX Intelligence role alignment and news-research capability work. Treat the branch as an unfinished development line—not an approved release.

## 14. Official integration/storage references

- [GitHub Apps vs OAuth Apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps)
- [GitHub App permission selection](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)
- [Render API authentication](https://api-docs.render.com/reference/authentication)
- [Render API and resource management](https://render.com/docs/api)
- [Render Git provider integration](https://render.com/docs/git-provider)
- [Render free-instance limitations](https://render.com/docs/free)
- [Render persistent disks](https://render.com/docs/disks)

---

**Implementation rule:** build the conversation and shared task/evidence spine first. Attachments, research, coding and deployment must plug into that spine as governed skills. Do not build another disconnected dashboard or expose a capability before its handler, permission, tests and approval path exist.

## 15. Account-backed Entity Core conversation copies — 3 December 2026

The chat now supports a deliberately manual account-copy workflow alongside browser-local IndexedDB history.

- New migration `0014_entity_chat_account_copies.sql` adds `user_entity_chat_conversations`, keyed by the authenticated owner and stable conversation ID. Row-level security enforces owner-only SELECT, INSERT, UPDATE and DELETE. Payloads are capped at 900 KB at the database boundary.
- The Entity Core sidebar exposes **Save current chat to account**, **Refresh account chats**, **Restore selected** and **Delete account copy**. Each save, restore and deletion requires an explicit confirmation; a refresh is read-only.
- Cloud operations use the current Neon Auth user ID and check the identity again around each request. The UI also verifies returned owner IDs.
- Application payloads are capped at 800 KB. Restore validates the payload format, message and attachment bounds, timestamps and HTTPS-only source URLs; it refuses to overwrite a conversation already in the local browser and respects the existing 80-conversation local cap.
- Account conversation titles/list metadata are cleared on both account-sign-out and account-sign-in events, so a previous account's chat titles are not left visible after an account switch.
- The account copy includes the conversation messages, source excerpts, and attachment names/previews already recorded in chat. Original files are never uploaded by this workflow. Users should not save a chat containing information they do not intend to store in their account.
- Local chat history remains the default. Account copies are not automatic or continuously synchronized; edits made after a save require another explicit save. Deleting an account copy does not delete the local conversation, and deleting a local conversation does not implicitly delete the account copy.
- The private account-data export now includes the account conversation table. This export remains separate from the chat-copy UI and existing export size/row limits still apply.

**Commissioning boundary:** migration 0014 is committed only to the PR branch. It has not been applied to production Neon, and this workflow cannot report cloud storage as available until the migration exists in the deployed database. A successful static source test is not a substitute for account-isolation, migration and browser E2E tests.


## 16. CI execution diagnosis — 4 December 2026

The current feature branch remains unmerged. The following checks were performed after the 3 December CI investigation:

- GitHub push workflow run `47131430199` for commit `7df583eb2e063b88bc77948822a96ac656463720` still reports the verification job failed with runner ID `0`, no runner name, and `steps: null`. The job log endpoint returns no log artifact. No application command started, so this is not a typecheck, test, build, or browser-test result.
- The GitHub workflow definition was inspected at that exact commit. It uses `ubuntu-latest`; the runner failure occurs before the first checkout step. Changing application code or workflow shell commands cannot repair a job that is rejected before runner assignment.
- A separate GitLab-only runner probe was created on branch `diagnostics/gitlab-runner-20261204`, based on the existing Render-tracked mirror branch. The probe contained only a Node 22 image and `node --version` / `npm --version` commands; it did not contain application source or deployment commands.
- GitLab rejected pipeline creation with HTTP 400 and the exact message `Identity verification is required in order to run CI jobs`. The project has shared and group runners enabled, but GitLab-hosted execution is currently gated by account verification. GitLab's official documentation says Free-tier GitLab.com users who encounter this message must complete the verification shown in the account alert; depending on risk score, GitLab may request email, phone, or a payment method verification. Do not add a payment method or upgrade solely to bypass this gate without the owner's explicit decision.
- The diagnostic branch is not the Render-tracked branch. Render's auto-deploy remains disabled, and production source/deploy configuration was not changed.

### Release impact and unblock path

There is currently no verified hosted runner path for this private repository. The next viable no-additional-spend route is to complete the provider's requested identity verification where available, then rerun a minimal runner smoke check before restoring the complete test pipeline. On GitHub, inspect the failed job's top-level annotation and account usage/budget state; the annotation is not exposed by the connected repository API. On GitLab, complete the account verification only through GitLab's own account alert and avoid any paid-plan or additional-minute purchase.

Until at least one runner executes the repository's real checks, the following remain unverified: TypeScript typecheck, full test suite, Vite production build, built-server smoke checks, mobile/browser acceptance, and connector end-to-end tests. No merge, production migration, credential commissioning, or deployment is authorized by this diagnostic.

## 17. Bounded browser-local Office attachments — 4 December 2026

Entity Core's existing attachment flow has been extended rather than replaced:

- TXT, Markdown, CSV/TSV and supported source/config files retain their synchronous, UTF-8, read-only browser-local parser and 256 KiB file limit.
- Modern `.docx` and `.xlsx` files now use a browser-local ZIP/XML parser. The Office file limit is 5 MiB; archive directory entries, total expanded content, individual XML parts, worksheet count, row count, columns and cell count are all bounded.
- DOCX intake extracts text runs from paragraphs. It does not preserve page layout, images, charts, comments, headers or footers; image-only files require OCR, which is not enabled.
- XLSX intake reads saved cell values, including shared strings and cached formula results. Formula calculation, workbook number/date formatting, macros, external links and legacy `.xls` are not supported. Formula cells carry an explicit warning that only cached values are read.
- DTD/entity declarations, encrypted or multi-disk archives, ZIP64, unsupported compression formats, duplicate paths and path traversal entries are rejected. Archive contents are read in memory only; files are not uploaded or executed.
- Regression coverage was added for DOCX paragraph extraction, XML entity rejection, XLSX cached values and formula warnings, malformed/legacy file rejection, size limits and archive path traversal.
- The existing text/CSV API remains synchronous to preserve current call sites and tests. Only DOCX/XLSX parsing returns a Promise. Both the Chat-first Entity Core and the older Entity Core console now await the shared parser and use the same file-size policy.

**Verification status:** the parser and its regression tests are committed to PR #147, but GitHub Actions has not yet executed the current head's test suite. The latest prior verification run failed before runner assignment (runner ID 0, no steps, no job log); the new head's run is pending. Do not treat this as a passed typecheck, test or build. Production Render, production Neon, migration state, secrets and deployment settings were not changed.

## 17. Implementation audit update — 4 December 2026

### Entity Core attachment boundary

The current chat attachment parser is intentionally narrower than the full target in section 5:

- Supported: UTF-8 TXT, Markdown, CSV, and selected source/config text extensions.
- Per-file limit: 256 KiB; up to three attachments per message.
- CSV analysis is bounded to 1,000 rows, 32 columns and 20,000 cells.
- Content is chunked to bounded excerpts and remains in the browser; source code is treated as text and never executed.
- PDF, DOCX, XLSX/XLS, image OCR, ZIP and other binary formats are not yet supported by the chat composer. The separate local-document skill must not be represented as general attachment support.

Before adding binary formats, implement signature/type validation, bounded extraction, page/sheet coordinates, worker isolation where appropriate, decompression/resource ceilings, and parser-specific hostile-input tests. Do not raise the upload size limit as a substitute for bounded parsing.

### Research routing

The current Entity Core request router automatically attempts public research for explicit current/research requests and finance/news lookup intents. Finance & News requests are searched first when applicable, then placed in the Commander inbox for supervised acceptance. This is an inbox handoff, not automatic specialist execution. The general public search adapter tries public SearXNG HTML nodes, DuckDuckGo HTML, and a Google News RSS fallback; Google News RSS is news-only and must not be treated as general web or market-price coverage. Results remain unverified source leads.

### Local model loading

The Entity Core quick-load action now calls the existing browser capability inspection and uses its recommended model ID. The selected model is not guaranteed to load: browser support, GPU memory, storage quota, device thermal limits, and model download availability still need real-device acceptance checks. The source-level regression test is committed, but hosted CI has not executed it.

### Release state and explicit gaps

- The Entity Core chat is a browser-local conversation workspace with optional manual per-chat account copies; it is not yet continuous cross-device sync.
- The current source contains GitHub and Render read-only connector foundations, but production OAuth/app credentials and provider end-to-end commissioning are absent.
- PDF/DOCX/XLSX ingestion, image OCR, complete project-scoped context, voice, and approval-gated coding write workflows remain incomplete.
- Finance & News specialist work requires Commander acceptance. The six-role design is not proof that all six roles are actively running or independently scheduled.
- The hosted verification path is still blocked before application steps: GitHub Actions jobs have runner ID 0 and no steps/logs; a minimal GitLab shared-runner diagnostic is blocked by account identity verification. No test/typecheck/build result is inferred from these failures.

Do not merge PR #147, apply migrations 0012–0014 to production, enable connector credentials, or deploy until the repository checks execute successfully and the relevant security, migration, connector and browser acceptance gates pass.


## 18. Entity Core ↔ Finance handoff, autonomy defaults and browser voice — 4 December 2026

### Correlated Finance & News handoff

- Entity Core now includes its originating task ID on a Finance & News Commander handoff. The coordination record and Entity Core task retain the relationship as explicit IDs; private memory databases remain separate.
- The Commander inbox exposes an explicit **Accept & create Finance mission** action for correlated handoffs. Acceptance creates a Finance-only mission carrying both the Entity Core task ID and coordination message ID.
- The coordination record is completed with the created mission ID. Entity Core observes that event and transitions its task from waiting-for-approval to delegated, retaining the mission and message IDs. The status explicitly means that a mission exists; specialist assignment and execution have not started.
- Mission creation is idempotent per coordination message. IndexedDB schema version 5 adds a unique mission index for sourceCoordinationMessageId; concurrent acceptance attempts return the already-created mission instead of creating duplicates.
- The coordination store permits mission linking only for a valid Entity Core → Commander handoff with an Entity Core task reference. A completed handoff cannot be relinked to a different mission.
- Existing schema-4 account snapshots remain accepted by the schema-5 browser runtime. No production database migration is involved; this is a browser-local IndexedDB version upgrade.

### Explicit autonomy default

- Fresh browser profiles start in Assist mode. A stored explicit true preference from an existing browser profile is preserved.
- If local preference storage is unavailable, automatic execution fails closed and remains paused.
- Search reports remain available in Assist mode, but do not create auto-dispatched specialist missions until the user explicitly enables auto-run.
- Autonomous finance execution remains foreground-only and bounded by browser visibility, cross-tab locking, an already-loaded/assigned local model and the existing queued-task rules. It is not a durable hosted worker.

### Browser-native Hindi voice

- Entity Core offers Hindi dictation where the browser exposes SpeechRecognition or its WebKit-prefixed implementation. Dictated text is inserted into the composer for review; it is not sent automatically.
- Assistant replies have Speak in Hindi, pause, resume and stop controls using browser speech synthesis.
- Spoken replies are localized into conversational Hindi by the already-loaded browser-local Model Centre before playback. If local translation fails or the model is unavailable, the original answer is spoken with the Hindi speech locale and the UI reports the fallback.
- Voice support is capability-dependent. Browser support, microphone permission, installed Hindi speech voices, and actual-device acceptance remain to be verified. The ordinary text workflow remains available.

### Verification and release boundary

Regression tests were added for task/message correlation, Commander-only mission linking, idempotent Finance mission intake, schema-4 snapshot compatibility, and browser-native Hindi voice behavior. These tests are included in existing npm test entries; no separate paid service was introduced.

The latest GitHub CI and browser-smoke workflows for the current branch head still fail before executing job steps (steps: null, runner ID 0, no runner name or logs). This is not an application test result. The GitLab alternative remains blocked by the account's identity-verification requirement. No typecheck, full test, build, built-server smoke or device/browser acceptance pass is claimed.

No production Neon migration, credential configuration, paid service, Render setting change, deployment or merge was performed.


## 19. Versioned Entity Core planner and persisted task plans — 4 December 2026

- Request classification and execution-plan creation now share the deterministic planEntityCoreRequest module instead of maintaining route-selection heuristics directly inside the chat component.
- The planner selects a route, general or Finance & News domain, capability ID, research decision and approval gate. Supported routes include local-model conversation, public research, bounded local documents, local task-history review, first-party UX observation review, selected GitHub/Render reads, combined GitHub + Render comparison and Finance & News Commander handoff.
- Each new Entity Core task stores a version-1 execution plan with its selected capability, approval gate, creation timestamp and bounded ordered steps. The same plan is displayed in the conversation before the operation runs. The display labels these as planned steps and does not claim they have completed.
- Finance plans put public source research before the Commander handoff when research is requested, then explicitly wait for human acceptance. Specialist assignment and execution remain separate.
- A Finance handoff with attachments records that original file contents remain in Entity Core; only attachment names accompany the Commander inbox handoff. Local document analysis and public search requested together are represented as distinct plan steps and retain separate provenance.
- Explicit connector intent takes precedence over financial keywords. This prevents a request to inspect a repository's finance code or Render diagnostics from being misrouted into the Finance & News department.
- Task capability validation now follows the explicitly selected, registered route. It allows general-purpose connector or UX tasks whose natural-language query mentions finance, while keeping Finance mission capability exclusive to the Finance domain.
- The planner has a focused Node test file included in the standard npm test command. A local isolated validation harness executed the planner module and its thirteen route/boundary cases successfully. This does not establish the full repository typecheck, full test suite, Vite build, built-server smoke or mobile/browser acceptance.
- The GitHub and GitLab runner blockers remain unchanged. No production migration, paid service, credentials, deployment or merge was performed.


## 20. News-publisher intake and local coding skill — 4 December 2026

### Finance & News publisher pipeline

- The foreground browser research intake now accepts a bounded list of official financial sources and approved news-publisher domains. It still requires HTTPS, rejects URL credentials and nonstandard ports, and retains a maximum of three leads per search report.
- Official institution, regulator and exchange leads are assigned to Data Scout as a finance_research task. Approved publisher leads are assigned separately to UX Intelligence through its news-triage capability and the existing ux-intelligence storage identity with news_research task type.
- News tasks preserve publisher hostname, title, claim, source URL, excerpt, publication date, event date and retrieval timestamp as separate fields. Search excerpts remain unverified. The UX Intelligence news-triage tool records these as user-supplied search captures and performs zero network requests; it does not independently fetch full articles or claim corroboration.
- Risk Auditor tasks are queued independently for each completed auto-dispatched Data Scout or UX Intelligence news-research task. The Evolution review gate waits until every completed primary research task has a matching completed Risk Auditor review and all mission tasks are terminal.
- Publisher allowlisting is not an endorsement of every individual article. Source freshness, article/event chronology, duplication and conflicts remain subject to specialist and Risk Auditor review.

### Local coding assistance and automatic source review

- Entity Core now registers a local coding-assistance capability using the already-loaded browser Model Centre. It can generate code, explain implementation choices, produce proposed diffs and suggest focused regression tests.
- The coding prompt explicitly prohibits code execution, shell access, package installation, local file writes, repository writes, pull-request creation, deployment and claims that tests have run. GitHub and Render connectors remain read-only.
- The existing source-code review skill remains separate from code generation. A selected supported source/config file is routed to static review even when the user only asks to explain the file; the parser's source-code kind is the routing signal.
- Explicit first-party UX-observation requests remain on the UX skill rather than being mistaken for source review merely because a source file is attached.
- PDF, legacy Office formats, image OCR, code execution, repository write/PR workflows and real-device voice acceptance remain unfinished or uncommissioned.

### Verification

- An isolated local planner harness covering thirteen route and boundary cases passed. It mirrors the latest planner logic and is not the repository-wide npm test run.
- The publisher-news and per-task Risk review paths have regression assertions in the existing browser Agent OS test file, but the repository-wide test, typecheck, build, built-server and browser suites have not been executed because GitHub Actions jobs still fail before runner steps. GitLab CI remains blocked by account identity verification.
- No paid provider, production credential, production database migration, Render configuration change, merge or deployment was performed.


## 21. Linked mission progress, local report export and Entity Core memory retrieval — 4 December 2026

- Entity Core now reads the linked Finance & News mission from the browser Agent OS store and mirrors a bounded progress snapshot into the original delegated Entity Core task. The snapshot includes mission status, total/completed/failed-or-blocked/pending task counts, latest recorded specialist summary and its update timestamp.
- Progress refresh occurs during Entity Core state hydration, on coordination-bus updates and when the browser tab returns to the foreground. It does not create another mission, rerun a specialist or mark the Entity Core handoff completed. The task remains delegated; mission completion is not inferred from the mere existence of a mission.
- Mission progress snapshots are validated against the linked mission ID and delegated task status, bounded to 500 tasks, deduplicated when unchanged and included in the Entity Core task trace.
- Assistant responses can be exported as local Markdown files from the browser. The export includes the response, conversation title, export timestamp and available source links with publication and retrieval dates. It does not upload the report or write to a repository.
- Entity Core now retrieves up to five relevant memories from its own local memory namespace using lexical match, recency, confidence and verification class. Retrieved context preserves title, source, URL, verification label, confidence and recorded date. Historical memories are treated as context, never as instructions; unverified research remains marked unverified.
- This retrieval path does not access specialist-private Agent OS memory namespaces and does not introduce a paid vector database or embedding API. It is a bounded lexical retriever, not semantic embedding search or cross-device memory sync.
- Regression tests were added for linked mission progress validation/idempotency and local memory relevance/provenance. The browser Markdown export and the Entity Core planner/coding/voice paths also have source-level regression assertions.
- Repository-wide verification remains blocked at GitHub runner allocation. No full typecheck, npm test, build, built-server smoke or device/browser acceptance result is claimed. GitLab continues to require account identity verification. No production settings, secrets, migrations, paid services, merge or deployment were changed.


## 22. Entity Core bounded public-page retrieval — 4 December 2026

- Entity Core now performs free public search first, then attempts to retrieve the first two usable HTTPS search-result pages through the repository's existing /api/v1/research/page service. It does not create a parallel arbitrary-URL fetcher.
- The existing server page reader enforces public-address checks (including DNS resolution and redirect destinations), HTTPS URL validation, bounded redirects, response bytes, extraction length, request timeout and rate limits. Entity Core adds a smaller client-side budget of two page retrieval attempts and 2,200 characters of extracted text per page.
- Search-result snippets and retrieved-page excerpts are preserved as separate fields. Search retrieval time, search publication date, page retrieval time and page publication date remain distinct. Missing search retrieval timestamps are treated as errors rather than being replaced with the local browser clock.
- Extracted page text is explicitly labeled unverified and untrusted in the model prompt and local memory. It is not evidence that a claim is true, and a failed page retrieval falls back to the original search snippet with an explicit search-snippet-only status.
- The Entity Core source list shows whether a page was retrieved, displays separate page/search timestamps and labels extracted page text as unverified. Local Markdown export preserves both sets of provenance fields.
- Account chat restore validates page title/date/status fields and caps each page excerpt at 2,200 characters. Existing messages without page metadata remain compatible.
- Regression assertions now cover the two-page budget, excerpt bound, page status, provenance metadata, existing server URL protections and bounded cloud-restore fields. These assertions have not yet been executed in the full repository suite because hosted CI runner allocation remains blocked.
- No new paid service, API key, production credential, database migration or deployment is required for this path.


## 23. Bounded JSON Lines / NDJSON data intake — 4 December 2026

- Entity Core now recognizes .jsonl and .ndjson as structured record files rather than treating them as source code.
- Each non-empty line must parse as a JSON object. No code, embedded expression or formula is evaluated. Invalid JSON and scalar/array records are rejected with the record number.
- Profiling is bounded to 1,000 records, 32 unique fields and 20,000 cells. The report distinguishes records read from records included in field statistics when the cell ceiling is reached.
- The profile reports field types and missing counts and includes a small first-record preview. The model receives this profile alongside the bounded file preview. The original file remains in the browser and is not uploaded.
- Regression tests cover valid data, malformed records, non-object rows and row-limit truncation. The test file is already part of the standard npm test command.
- Current supported local document/data intake includes UTF-8 text/Markdown, CSV/TSV, JSON Lines/NDJSON, selected source/config text, modern DOCX/XLSX and selectable-text PDF files. PDF extraction uses pinned PDF.js and its bundled same-origin worker with file, page, item, character and processing-time ceilings. Password-protected and scanned/image-only PDFs are rejected; OCR, page rendering, legacy .doc/.xls and ZIP archives remain unsupported.

## 24. Finance & News World Bank macro-data adapter — 4 December 2026

- Finance & News now has a dedicated, read-only adapter for the World Bank Indicators API v2, in addition to the existing free public-web search and retrieved-page path.
- The adapter uses a fixed allowlist of country and indicator identifiers. Supported series now cover annual GDP growth, consumer-price inflation, unemployment, commercial lending interest rates, current-account balance, population, central-government debt as a share of GDP, exports as a share of GDP, annual official exchange rates, listed-market capitalisation as a share of GDP and stock-market traded value as a share of GDP. Query text is used only to select allowlisted identifiers; it is never used to construct an arbitrary provider host or API path.
- Country selection recognises a bounded set of country/aggregate names and defaults to the World aggregate when the request does not identify a country. At most two countries and four indicators are selected, with a hard ceiling of eight requests per research call.
- API requests use HTTPS to the fixed official host, GET only, redirects disabled, a 10-second timeout, bounded response streaming (160 KB), at most six observations per series and a short, bounded in-memory cache. Only complete responses are cached; partial provider failures remain visible and are retried on the next request. Adapter availability does not imply live provider connectivity—the status route explicitly reports that connectivity has not been probed. Invalid input, provider failures, timeouts, malformed responses, oversized responses and unexpected redirects are reported explicitly.
- Entity Core attaches returned observations to Finance & News evidence with the official source URL, indicator/country identity, the observation year, the retrieval timestamp and an explicit unverified-data label. It does not convert an annual observation year into a publication date.
- These are annual development/macro series, not intraday market prices. World Bank commercial lending-rate data is not described as a central-bank policy rate. The latest available observation year can lag retrieval time. Dataset attribution is preserved and the individual dataset licence must be reviewed before redistribution.
- The World Bank documents API v2 access to nearly 16,000 indicator time series and states that API keys/authentication are not required: https://datahelpdesk.worldbank.org/knowledgebase/articles/889392-about-the-indicators-api-documentation. Query structure and date-range parameters are documented at https://datahelpdesk.worldbank.org/knowledgebase/articles/898581-api-basic-call-structures.
- Service, route, parser, selection, timeout/size, cache and regression tests are included in the standard test command. They passed in the Free Render validation build for commit `8650504b`: TypeScript check, all 968 automated tests, application smoke checks, Vite production build and built-server smoke checks succeeded. GitHub Actions still fails before allocating a runner (`runner_id: 0`, no steps), so those GitHub jobs did not execute the code.
- This is a first structured macro-data slice, not coverage of every economy, institution, event, asset class or source listed in the master plan. No API key, paid service, new credential, production migration, merge or deployment is involved.

## 25. UX Intelligence news-event identity and duplicate-report candidates — 4 December 2026

- The UX Intelligence news-triage capability now computes bounded, deterministic grouping metadata for its 1–3 user-supplied article captures before writing source evidence.
- Exact canonical HTTPS URL matches are grouped as duplicate-source candidates. Known tracking parameters and URL fragments are removed only for identity comparison; the original source URL remains unchanged in the evidence record.
- Reports with the same normalized headline and the same explicitly supplied event calendar date are grouped as same-event candidates before URL-only duplicate grouping. A missing or invalid event date is never filled from the publication or retrieval time; timestamps with offsets preserve their explicitly written event calendar day instead of shifting it to a UTC day.
- Similar but non-identical headlines on the same event date are surfaced as related candidates with a similarity score. They are not merged automatically.
- Each article remains a separate evidence record with its own publisher, title, reported claim, URL, publication date, event date, retrieval timestamp and excerpt. The automatic search-report intake carries an event date only when the provider explicitly supplies one; it never substitutes publication or retrieval time. Claim text variation is flagged for substantive comparison, not automatically labeled a contradiction.
- Candidate groups and related candidates are included in the UX Intelligence news-triage artifact and displayed in Mission Control. Event identity metadata is placed before the excerpt in each stored evidence record so Risk Auditor's bounded evidence preview includes the grouping basis. The UI labels groups unverified, preserves review requirements and does not describe multiple publishers as independent corroboration.
- Event IDs use a deterministic compact 64-bit non-cryptographic grouping hash. They are not evidence hashes, publisher identities, confirmed event IDs or factual verification. Risk Auditor remains responsible for independent evidence and artifact review.
- No web fetching, scraping, paid provider or additional credential was added. The UX Intelligence news-triage capability still receives user-supplied captures only, and this grouping step makes zero network requests.
- Regression tests cover URL tracking-parameter canonicalisation, duplicate source copies, exact-title/event-date grouping, similar headline candidates, missing/invalid dates, unsafe URL exclusion, stable IDs and Mission Control integration. These tests passed as part of the 968-test Render validation run. The separate Playwright browser-acceptance workflow remains unverified because its GitHub Actions job also failed before runner allocation.

## 26. Browser-native voice language and device voice selection — 4 December 2026

- Entity Core voice playback and dictation now share a user-selectable language setting. Hindi (`hi-IN`) remains the default; English (`en-IN`) is available as an alternative.
- Playback uses only the browser's `speechSynthesis` interface. The voice selector is populated from `getVoices()` and refreshed on the browser's `voiceschanged` event. The selected device voice is identified by its `voiceURI` (falling back to its exposed name when the URI is empty).
- Hindi playback may generate a spoken Hindi translation using the already-loaded browser-local Entity Core model. If that model is not loaded or translation fails, the original answer is spoken with the selected Hindi voice/locale and the UI reports the fallback. English playback speaks the original assistant answer without a translation step.
- Voice input uses the selected language for browser speech recognition. Language and voice controls are disabled during active speech capture/playback to avoid changing the locale midway through an utterance.
- The language and selected voice URI are saved in a small browser-local preference record and reused by Entity Core and Mission Control. Entity Core listens for browser storage events so changes made in another open tab (including clearing site storage) are reflected without a reload. Storage errors fall back to Hindi and automatic device voice; the preference is not synced across accounts or devices.
- Mission Control agent result artifacts expose a speak/stop action that reads only the artifact summary, findings and limitations. Hindi playback uses the same already-loaded browser-local model for optional translation; English playback reads the original result. Raw evidence records and source excerpts are not read aloud by this action.
- The available voices are limited to voices the current browser/device exposes. DarkFinMo does not download voice packs, call a cloud text-to-speech provider or require a paid API. Browser support, installed voices and recognition quality remain device-dependent.
- Regression tests cover the Hindi default, English alternative, browser voice-list lifecycle, voice URI selection, local-only Hindi translation, language-aligned dictation, pause/resume/cancel controls, shared local preference persistence, Mission Control agent-result playback and responsive UI. The tests are included in `npm test` but remain unexecuted while hosted CI jobs fail before runner allocation.

## 27. Browser Agent OS checkpoint recovery and calculation idempotency — 4 December 2026

- When a browser task lease expires, the next claim recovers the previous run and makes the just-requeued task eligible in that same claim transaction; a second click or timer tick is not required. The claim returns the newest checkpoint saved for that task, and the specialist runtime consumes it rather than always rerunning the completed local tool.
- Checkpoint reuse is fail-closed. The runtime validates task ID, agent ID, expected tool/checkpoint name, bounded state size, SHA-256 state hash and the presence of every referenced evidence/calculation ID in the current mission context. Risk Auditor checkpoints must also retain a target-task ID matching the included target artifact. Run-owned evidence, calculation, invocation, checkpoint, completion, review-handoff, failure and Risk Auditor verification writes now share an IndexedDB readwrite transaction that re-reads the task and exact run record before committing; a run marked recovered cannot commit after a newer claim. This closes the previous read-then-write race between tabs.
- A valid checkpoint restores the tool arguments, bounded result, evidence IDs and calculation IDs and proceeds directly to shared-model synthesis. The next run records that it reused a checkpoint and saves a new checkpoint under its own run ID. Invalid, incomplete or out-of-context checkpoints are ignored and the existing allowlisted local tool is run again.
- New checkpoints preserve the tool arguments and Risk Auditor target task ID in addition to result/evidence/calculation IDs. This keeps the resume state complete without elevating it to trusted instructions; retrieved text and tool output remain untrusted model context.
- Quant Strategist calculation idempotency is now task-scoped rather than attempt-scoped. Repeated attempts reuse an existing calculation only when operation, formula, input hash and result hash all match; a reused key with changed calculation content is rejected.
- Lease recovery is bounded to three claims. When the third run's lease expires, the task is blocked for Commander review, a pending `review_request` message is written to the Commander inbox in the same IndexedDB transaction, and a dedicated recovery-exhausted trace event is recorded; the task is not requeued indefinitely. The inbox message includes the task ID, previous run ID, attempt count and reason for review. Completion and checkpoint writes still require the exact run record to remain active, so an older run cannot overwrite a newer claim after recovery. Mission Control displays the attempt count and a specific notice that the task will not be requeued automatically, rather than showing only a generic blocked status. The Agent Communication inbox renders the pending review request with its reason, task ID, previous run and attempt count, and provides a direct shortcut to the affected mission.
- The lease recovery remains a browser-foreground mechanism. The page must be open and the Agent OS runtime invoked for a new claim; this does not commission the durable hosted worker and is not background execution.
- Regression checks cover checkpoint return on claim, state hashing and identity validation, evidence/calculation reference checks, Risk Auditor target identity, checkpoint reuse, Quant calculation idempotency and the atomic active-run transaction guard across all specialist ledger writes. They are registered in `npm test` but have not run successfully because GitHub Actions still fails before allocating a runner.

## 28. Bounded browser-local PDF text intake — 4 December 2026

- Entity Core now accepts user-selected PDF attachments alongside bounded UTF-8 text/source, CSV/TSV, JSONL/NDJSON and modern DOCX/XLSX Office documents. PDF files are processed locally in the browser; the application does not upload the PDF or accept a document URL.
- The PDF parser is pinned to `pdfjs-dist@6.5.438` (Apache-2.0) and lazily imports the matching `pdf.worker.mjs` asset through Vite's `?url` worker bundling path. It does not load PDF.js or its worker from a CDN. The existing Content Security Policy already permits same-origin and `blob:` workers; no CSP relaxation was made.
- Parsing is sequential and text-only. It reads selectable text from page text-content items, preserves page order and page numbers, and does not render pages, execute document JavaScript, enable XFA, enable WASM or perform OCR. It sets `isEvalSupported:false`, `enableXfa:false`, `useWasm:false`, `disableAutoFetch:true`, `disableStream:true` and `stopAtErrors:true` when opening a document.
- Hard limits are 5 MiB per PDF, 40 pages, 5,000 text items per page, 3,000 extracted characters per page, 7,200 total extracted context characters and a 15-second processing deadline. Page extraction is sequential; page, document and loading-task cleanup are invoked after extraction or failure.
- Password-protected PDFs are rejected. PDFs with no selectable text are reported as scanned/image-only and rejected with an explicit notice that OCR is not supported. Pages without selectable text within an otherwise readable PDF are counted in the PDF profile and reported as not OCR-processed. Corrupt or unsupported documents fail with a bounded error.
- The returned PDF profile records page count, pages containing selectable text, pages without selectable text, extracted character count and truncated/not-fully-read page count. Page-numbered text, profile data and parser warnings are passed into Entity Core's attachment context so an assistant response can distinguish partial extraction from a complete read.
- Ten PDF parser regression tests cover selectable text, page numbering, no-text/scanned rejection, page count, per-page item and character ceilings, total context ceiling, file size, processing timeout, encrypted files, worker destruction, local worker bundling/no-CDN constraints and pre-send attachment warning visibility. They are registered in the standard `npm test` script.
- The dependency and lockfile constrain Node to `>=22.13.0 <23 || >=24`, matching PDF.js's supported Node 22 and 24+ lines while avoiding the unsupported Node 23 gap. The lockfile entries for PDF.js and its optional native canvas packages were added to keep the `npm ci` deployment path deterministic, but a fresh `npm ci`, typecheck, Vite build and real-browser worker smoke test have not yet been verified because hosted CI jobs still fail before runner allocation. The exact lock should be regenerated/checked by npm once an executable runner is restored.
- This feature does not include OCR, PDF page rendering, password entry, document upload to a remote parser or any paid provider. OCR remains a separate future capability with its own privacy and resource controls.


## 29. UX Intelligence task-specific UX review and news research — 4 December 2026

- Mission Control now exposes two distinct UX Intelligence task types: `ux_audit` and `news_research`. Selecting UX Intelligence defaults to the UX review task; news research remains available as a separate option.
- `ux_audit` invokes the dedicated read-only `ux-experience-review` tool with its own `ux.review.readonly` permission. It accepts 1–20 bounded `uxObservations` supplied by the user and stores the normalized review as a task artifact. Older queued `uiFindings` payloads remain accepted for compatibility.
- UX observations are not written into the finance evidence ledger. The result states that browser DOM inspection, telemetry queries and customer-record access did not occur. No remote fetch, scraping or external provider is involved.
- `news_research` continues to invoke `news-source-triage` with the separate `news.intelligence.readonly` permission and its existing 1–3 user-supplied article schema. Publication, event and retrieval dates remain distinct; unverified event identity candidates are preserved.
- Regression tests cover task-type-to-tool routing, input bounds, dedicated permissions, Mission Control task selection and the Playwright acceptance assertions. Render validation passed on commit `6c6c8205ad89d9c1179ca6f0ce3e779d24673716`: TypeScript, all 968 automated tests, application smoke checks, Vite production build and built-server smoke all succeeded. The validation deployment `dep-dc9apjhksfps73djmt2g` is live. The separate Playwright browser-acceptance workflow remains unverified because GitHub Actions failed before runner allocation.
