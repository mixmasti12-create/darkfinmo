> **Current source of truth (27 December 2026):** [Current live state](CURRENT_LIVE_STATE_2026-12-27.md) supersedes older main, Render, PR-head and dependency status below where they conflict. Historical entries remain retained.

## Latest dependency and exact-head reconciliation — 27 December 2026

This is the latest verified continuation snapshot. It supersedes earlier December 22–27 statements about dependent PR heads, behind counts and validation status where they conflict. Historical checkpoint entries remain preserved.

### Repository, production and release governance
- GitHub `main` remains `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production` service `srv-dc4l60e1egvs738s0r2g` is not suspended, tracks `main` with checks-pass auto-deploy, and remains live on deployment `dep-dckru6s9v7es739ju7n0` at the same SHA. Deployment finished 22 December 2026 at 00:08:23 UTC.
- Canonical Render URL from service metadata: `https://darkfinmo-production.onrender.com`. The browser inspection endpoint cannot access it, and the container has no DNS resolution for the host. No production HTTP/browser smoke test is therefore certified; this is an inspection-environment limit, not proof of outage.
- GitHub `main` remains unprotected; required status-check enforcement is off and the repository rulesets collection is empty. The connected GitHub integration has no branch-protection write action. No independent approving review was recorded for the inspected application PRs.
- GitLab backup `darkfinmo/darkfinmo` remains private with protected `main`; developers cannot push or merge directly. Its latest merge commit includes the GitHub production baseline as a parent and direct tree comparison showed no file differences against that baseline.
- Neon production default branch metadata says `main` is archived since 24 December while Auth and Data API metadata remain enabled. This is consistent with automatic idle-branch archiving; no branch was restored or modified.

### Refreshed critical PR heads and ancestry
All following dependent branches were refreshed with non-force two-parent merge commits. GitHub compare now reports zero commits behind at each immediate dependency edge:
- #798 release-safety parent: `208f893e6d24ff1a62c8a18b293e48673d51d97e`, based on current `main`.
- #799 research/chat quality: `58163910dcceff5966f98f1df3140ba35779a383` → #798.
- #800 browser-model cancellation: `a43ff8578e328e5ef3814d81b876a11f62182896` → #798; #811 neutral cancellation UX: `77105e50a11694da9420dfdea892f34c4ec91227` → #800.
- #801 durable PostgreSQL scheduler: `ce03573430b0ac5b07319df46b4918ea37e0384d` → #798.
- #803 Neon object storage: `357a5f96b460fdedacbe0c4f81693d07f8b46cbd` and #805 Risk provenance: `0bfb2c4750a1b9228b0d98dd6b11c4159faf30a0` → #801.
- #806 read-only S4 recovery: `292a9306aedad7f0fee7daa7a86696f2550778d3` and #810 UTF-8 artifact-size guard: `61d3b762bb2549df93283d1329d4387a51ff30f1` → #803; #807 Linux sandbox: `2a9d08954bcb851f0ebe10d00e89c6cab8e158b7` → #806.
- #809 search stop controls: `196674b319a6bea7b4be59cc3127f9f3dfaf6b81` → #799; #812 server disconnect cancellation: `58e0eeef834edbc2d01a077b7be97b6935f0ba9e` → #809; #816 unavailable-body provenance: `21d7530cdb1fcaeb0d29e911764b80ed6962bf9d` → #812.
- #813 device-profiler fault isolation: `200d5751fa70aaedb0313590c29f9e4eec46b146` and #814 specialist account-switch acceptance: `f213a3dd59ad1a46c6cec481985234e3459563c9` → #798.
- #808 documentation branch was refreshed onto #798; its preceding head `6177114106e1a56b7284206493d071116ab2fb8f` passed push/PR CI and CircleCI. This checkpoint commit itself will trigger new exact-head documentation checks.

### Exact-head validation
- #798–#812 and #814/#816 have successful exact-head GitHub Actions push/PR checks and CircleCI. #801/#803/#805/#806 also passed PostgreSQL conformance; #807 passed the dedicated Bubblewrap namespace/secret-denial/hard-process-kill qualification.
- #813 passed exact-head push and PR general CI after rerunning previously cancelled jobs, plus the dedicated real-Chromium device-profile qualification and CircleCI.
- #814 passed both general CI events, the dedicated Chromium specialist account-switch test and CircleCI.
- #810 retains the non-allocating `Buffer.byteLength(content, "utf8")` guard before Buffer allocation. Its regression uses real U+0800 characters whose encoded UTF-8 length exceeds 128 KiB while UTF-16 code-unit length remains below the limit. The pre-refresh code head passed full push/PR CI and CircleCI; refreshed current head has its own push/PR CI and CircleCI success.

### Remaining security/release gates
- #805 still requires an authenticated server-owned worker-principal identity. The code currently accepts caller-supplied `workerId` labels and persists those labels as event actors; distinct labels do not prove distinct authenticated runtime principals. A review note is recorded. Do not commission scheduler workers until identity attestation is bound to task, lease and fencing token and spoof/replay tests pass.
- Main remains unprotected and independent approval is outstanding. Green CI and zero-behind ancestry do not authorize merge.
- No application PR was merged, no Render deployment or environment/secret change was made, no Neon migration/storage credential was applied, and no scheduler worker, poller, recurring schedule or recovery executor was activated.
- Keep the user's order: finish and accept P0–P10 before P11 backend Model Centre and P12 provider cutover.


---

## Live source-of-truth update — 27 December 2026

This overlay supersedes earlier statements about current repository heads, production revision, dependency state and release gates where they conflict. Historical entries remain preserved. The integrated master execution plan is `docs/DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md`, latest reconciled in PR #808 at commit `6416baa3369c8e7cd749c82358679488174386c9`.

### Verified release baseline
- GitHub `main`: `d7557d94d38cdb83fda96f6808a91577c651ee77`.
- Render `darkfinmo-production`: `srv-dc4l60e1egvs738s0r2g`; latest deployment `dep-dckru6s9v7es739ju7n0` is live on the same SHA, finished 22 December 2026 at 00:08:23 UTC. It tracks `main` with checks-pass auto-deploy. No newer production deployment was found.
- Render log/metric queries for the recent window returned no records, and external probes could not reach the public URL from the available inspection channel. Website health is therefore not certified either way; a real external browser/API smoke test remains outstanding.
- GitHub `main` is unprotected, required status-check enforcement is off, and the repository rulesets collection is empty. The current connection offers no branch-protection write action. No independent approving review is recorded for the inspected implementation PRs.
- GitLab backup `darkfinmo/darkfinmo` remains private with protected `main`, developers cannot push or merge directly, and the backup history includes GitHub production baseline `d7557d94...`.
- Neon `darkfinmo-production` default branch metadata reports `main` archived since 24 December; its Auth and Data API metadata remain enabled. Automatic idle-branch archiving is consistent with this status. No production database was restored, awakened or modified.

### Current critical PR heads and validation
- #798 CI/release base: `208f893e6d24ff1a62c8a18b293e48673d51d97e`; exact-head GitHub push/PR CI, publisher read-only validation, device-capability Chromium qualification and CircleCI pass.
- #799 chat/search quality: `26fda36c0f2a47e10bdfbc7310d800950447bd26`; exact-head PR CI and CircleCI pass.
- #809 Free Web Research stop controls: `5847bc36d5bcc48c86f01ecfdb4eb83178a0d2fc`; exact-head PR CI and CircleCI pass; latest query returned no matching push-triggered run.
- #812 server disconnect cancellation: `00acdf9b509c1e18f1cbca865aa22fdf48f58434`; exact-head push/PR CI and CircleCI pass.
- #816 failed search-body classification and zero-source provenance: `c35992c6733daec430bc487f4e97f6648a17e39e`; exact-head push/PR CI and CircleCI pass.
- #800 browser-model load/inference cancellation: `39cacd01b616ea36d73bc46f5904cb91a143ba37`; PR CI and CircleCI pass. #811 neutral owner-cancel stop: `a77dfd6d69d75aa3fa6d9295067319e921e02e30`; exact-head push/PR CI and CircleCI pass.
- #810 object-storage size guard: `41665d2449151d8adb1e9f1db37e8f0037cbcac3`; new UTF-8 pre-allocation check and multibyte regression are committed. Exact-head GitHub CI is queued/in progress and CircleCI is pending; do not call this green yet.
- #801 PostgreSQL scheduler: `a86deb8778e47814a036b13d6d49742576b88bbc`; PR CI and PostgreSQL conformance pass. #803 object storage: `5760371fea84aebf06311f255c73736b6a080994`; PR CI and PostgreSQL conformance pass. #805 Risk provenance: `505baffb5f6a0b48431b553c1124b446fed04bd4`; PR CI and PostgreSQL conformance pass. #806 read-only recovery: `38e892b5c8470b5e1ee18c2ad97937a669df8c18`; push/PR CI, browser smoke and PostgreSQL conformance pass. #807 Linux sandbox draft: `f14e8d05818b3c0021f4c812b8fd6dc30d39f032`; push/PR CI, browser smoke, PostgreSQL conformance and sandbox qualification pass.
- #813 device-profiler fault-isolation draft: `a538ba5b55865626cddf78098e7fd97194fcb102`; push/PR CI and dedicated Chromium qualification pass. #814 account-switch specialist browser acceptance: `4cd4fcfd9c29dcc688d7642cf6ebb02eb98cbab8`; push/PR CI and dedicated Chromium acceptance pass.
- #808 integrated master plan: `6416baa3369c8e7cd749c82358679488174386c9`; CircleCI passes, while the two GitHub Actions exact-head runs were still in progress on last read.

### Dependency revalidation required
- #798 → #799: 25 commits ahead, 9 behind.
- #798 → #800: 17 ahead, 9 behind.
- #798 → #801: 15 ahead, 9 behind.
- #798 → #813: 7 ahead, 9 behind.
- #798 → #814 and #808: each 2 ahead, 5 behind.
- #799 → #809: 26 ahead, 10 behind.
- #800 → #811: 11 ahead, 1 behind.
- #801 → #803 and #805: each 1 commit behind their scheduler parent.
- #803 → #806 and #810 are current on their immediate parent; #806 → #807 is current.
- #809 → #812 and #812 → #816 are current on their immediate parents.

Green checks on earlier heads do not validate the integrated tree. Refresh/rebase dependent branches in order only after parent integration and run exact-head GitHub Actions, browser qualification and CircleCI again.

### Security and phase priority
- PR #805 now has an explicit review note: `runOneEntityCoreScheduledWorkItem` accepts a caller-supplied `workerId`, and the adapter persists that same label as the worker event actor. Different labels do not prove separate authenticated worker principals. S2/S3 commissioning remains blocked until a trusted runtime principal attestation is bound to task, lease and fencing token and spoof/replay tests pass.
- P0 answer-first same-turn chat/search and P1 existing in-flight integration/release safety remain the immediate work. P1 is not integrated or production-verified.
- Complete P0–P10 before starting P11 backend Model Centre or P12 provider cutover. Do not reprioritize backend model loading ahead of the user's existing roadmap.
- No application PR was merged, no Render deploy or environment/secret change was made, no Neon migration/storage credential binding was performed, and no scheduler worker, poller, recurring schedule or recovery executor was activated.


---

## Live acceptance and commissioning state — 22 December 2026

**GitHub main:** `d7557d94d38cdb83fda96f6808a91577c651ee77`. **Render production:** `darkfinmo-production` remains live on that exact SHA via deployment `dep-dckru6s9v7es739ju7n0`. This remains the only deployed application baseline.

**Free Web Research stop controls:** PR [#809] ready for review(https://github.com/mixmasti12-create/darkfinmo/pull/809), exact head `5ad6c8d30b942e7130c3af7f573875e5e797fb74`, is stacked on #799. Exact-head push CI [51057502369](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502369), PR CI [51057510613](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057510613), browser smoke [51057502376](https://github.com/mixmasti12-create/darkfinmo/actions/runs/51057502376) and CircleCI passed. The browser regression confirms both Stop-search and Stop-recovery, plus suppression of late responses after cancellation. This is **branch-level acceptance only**: the PR is not merged, not deployed and has no independent review. Rebase it after #799 is integrated, then rerun checks on the final head.

**Unresolved production gates:** #801 still requires reconciliation/rehearsal of the actual PostgreSQL login principal against migration 0024's SET-only service-role membership; #803 still requires actual private-bucket policy attestation and canonical evidence-row binding; #805 still requires authenticated independent worker identity rather than caller-supplied worker labels; #807 still requires production-host qualification, artifact-writer integration, independent security review and owner commissioning. The scheduler, storage and Risk-provenance proposals remain unmerged. No production DB migration, bucket binding, scheduler worker, poller, recurring timer, recovery executor or L3/L4 autonomy is active.

The complete pre-existing roadmap P0–P10 remains the priority. Backend Model Centre implementation and provider cutover remain deferred until P0–P10 is independently accepted and the final owner workflow has passed.

---

## Backend-first Model Centre addendum — 22 December 2026

This addendum extends Section 2 (Architecture that must be preserved) and supersedes earlier provider-priority wording where it describes browser-local WebLLM as the default long-term inference path. The permanent architecture remains one website, Entity Core central command, Universal Agent Runtime, Business Capability Layer, six stable employees, bounded temporary specialists and separate Node Agent OS, Browser Agent OS and Entity Core stores/private-memory boundaries.

**Model Centre direction:** make backend-managed local/open model inference the primary target. The backend Model Centre owns approved model registry, pinned artifact lifecycle and integrity, explicit load/unload, runtime health, inference queues, context/token/resource budgets, cancellation and model attestation. Entity Core and Universal Agent Runtime invoke it through one permission-checked provider-neutral contract. Each call remains bound to the exact account, employee, task, run, step, provider and model.

The existing Render Free website service remains the web/control plane; it must not host large model weights or substantial inference. The backend model runtime requires a separately resource-qualified private host and authenticated least-privilege connectivity. Existing Node Agent OS Ollama/llama.cpp loopback support is the implementation starting point, not proof that private remote connectivity or a production backend has been commissioned. Do not weaken loopback restrictions or expose an unauthenticated public model endpoint.

Browser WebLLM is retained as an explicitly selected optional transition provider until the backend path passes real-host, privacy, resource, cancellation, multi-role, browser and owner acceptance. Do not remove the browser implementation prematurely. The optional phone-local provider remains an edge option, not a requirement for the website. No silent provider switching, paid/cloud fallback, surprise spend or transfer of private employee memory to the model host is permitted.

The [Backend-First DarkFinMo Master Execution Plan](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md) is the governing execution and acceptance order. Backend Model Centre implementation is a later P11 initiative; the entire pre-existing roadmap P0–P10 must be accepted first. This addendum records the future model architecture without displacing current work. This addendum changes model hosting priority only; it does not weaken any role separation, kindness/equal-dignity principle, owner approval, Risk independence, free-first, no-trading, least-privilege or staged commissioning requirement.

---

# DarkFinMo Digital Workforce Charter

**Status:** Permanent architectural direction  
**Original charter baseline:** 11 December 2026  
**Latest strategic direction update:** 21 December 2026
**Product identity:** Adaptive governed AI organization; Finance is the first proving domain, not an exclusive product boundary.

## Strategic direction update — 21 December 2026

This update supersedes conflicting older finance-only or finance-first scope language below. DarkFinMo remains one existing website and one governed AI organization; it does not become a set of separate apps or independent employee chatbots.

The strategic progression is **Digital Workforce → Autonomous Departments → Governed AI Organization**. Entity Core is the central intelligence and command surface through which the owner and the organization communicate, plan, assign work, compose capabilities, inspect evidence, monitor progress and govern employees. The Universal Agent Runtime remains the governed execution/coordination layer; Node Agent OS, Browser Agent OS and Entity Core retain distinct identities, stores, permissions and private-memory boundaries.

Finance is the initial proving domain, not the permanent limit of the organization. Entity Core must adapt to real-world tasks by selecting existing capabilities and, where there is a genuine skill gap, creating a bounded temporary specialist from a reviewed role template. A specialist must have a scoped mandate, permitted tools, its own execution identity and task/run lineage, an isolated task-scoped workspace/memory, a supervisor, independent reviewer, resource/time limits and expiry. The six canonical employees remain permanent; temporary specialists cannot impersonate them, self-expand permissions or spawn unbounded descendants.

**Kindness is foundational to the operating ethic, not a cosmetic tone.** Treat people, cultures and future forms of intelligence with dignity. Do not discriminate or stereotype. Apply consistent standards fairly while accounting for relevant individual circumstances. Evaluate this through policy review, representative tests and bias evaluations; no model output or synthetic test alone proves fairness. Kindness does not remove the need for evidence, boundaries, honest uncertainty or accountability.

The owner remains the final governance authority for high-impact actions, production changes, external side effects and commissioning. Owner sign-in and real owner-operated acceptance are deliberately the final acceptance phase; they must not block independent implementation, source inspection, unit tests, mocked-auth browser tests or offline verification.

## 1. Strategic principle

DarkFinMo is an adaptive, AI-operated digital organization: a coordinated Digital Workforce whose agents take bounded responsibility for real jobs, compose permitted capabilities, collaborate across task domains, produce verifiable deliverables and improve through evaluated evidence. Finance remains the first proving domain; the shared organization and governance model is designed to support other real-world domains.

An agent is not operational merely because it can describe a job, has a persona, exposes a tool manifest or completes a synthetic demonstration. It is operational only when it:

1. receives an authorized task with a clear objective and completion criteria;
2. executes the work through its permitted tools and assigned model/runtime;
3. persists the task, run, checkpoints, evidence and deliverable;
4. verifies the result using an independent reviewer or deterministic verifier appropriate to the task;
5. communicates what it completed, what failed, what remains uncertain and what evidence supports the result.

The human owner remains the authority. Employee-level operational capability is the target; human-equivalent judgment, accountability or unrestricted authority is not claimed.

## 2. Architecture that must be preserved

This charter extends the existing DarkFinMo architecture. It does not create another product and does not replace or collapse any existing core.

- **DarkFinMo Entity Core — central command:** owner-facing interface, identity, shared organizational context, task coordination, communications, approvals and cross-runtime status projections. It remains distinct from execution runtimes.
- **Universal Agent Runtime — execution and coordination:** task lifecycle, scheduling primitives, event/handoff contracts, tool authorization, skills, model invocation attribution, checkpoints, evidence, receipts and runtime adapters.
- **Six specialist identities:** Commander, Data Scout, Quant Strategist, Risk Auditor, UX Intelligence and Evolution Agent. Each retains an explicit role mandate and scoped permissions, private memory, workspace, task queue, skills/tools, model policy, execution history and evaluation records.
- **Model Centre:** replaceable model adapters, specialist/local models, task-complexity routing, cost/reliability policy and deterministic fallback. Model changes must not require redesigning employee identities or task contracts.
- **Business Capability Layer:** reusable operational capabilities exposed through governed tools and workflows. A capability is not a new personality or chatbot; it is a bounded, testable way to perform work.

Node Agent OS, Browser Agent OS and Entity Core keep separate authoritative stores, identities, private memory and permissions. Cross-runtime projections may coordinate and reference work, but do not merge ledgers or copy private memory without an explicit governed contract.

## 3. Six roles and job boundaries

| Employee | Primary responsibility | Expected deliverables |
|---|---|---|
| Commander | Leadership, planning, task delegation, prioritization and accountable closeout review | Mission plan, assignments, status, readiness assessment and owner-facing report |
| Data Scout | Research and evidence acquisition | Timestamped source records, provenance, source limitations, missing-data report and research brief |
| Quant Strategist | Deterministic financial analysis, scenario work and forecasting | Reproducible calculations, assumptions, scenario ranges, uncertainty and model limitations |
| Risk Auditor | Independent integrity, provenance, policy and output verification | Invocation-bound verification receipts, failed checks, objections and explicit unresolved claims |
| UX Intelligence | Product experience, user workflow and finance/news interface analysis | Bounded UX audits, observation indexes, news triage and improvement findings |
| Evolution Agent | Post-mortems, failure-pattern learning and bounded improvement proposals | Evidence-linked lessons, targeted research follow-ups, inactive doctrine proposals and outcome evaluations |

The separation is intentional. Commander does not replace Risk review. Evolution proposes improvements but does not directly grant itself permissions, silently change production code or activate doctrine. Risk review of artifact integrity does not, by itself, establish factual truth, source independence or legal content-reuse rights.

## 4. Eight employee capabilities

Every employee should develop these capabilities, within its assigned role and permissions:

1. **Intelligence:** research, interpret, reason, plan and make bounded recommendations.
2. **Memory:** maintain identity, durable role knowledge, private memory, task history and lessons, with explicit scope and retention boundaries.
3. **Execution:** use authorized tools and systems to perform assigned work rather than merely describe possible actions.
4. **Communication:** report progress, blockers, decisions and evidence to the owner and other agents through auditable channels.
5. **Ownership:** maintain responsibility for the assigned task through completion, escalation or explicit hand-back; ownership does not imply human legal accountability.
6. **Collaboration:** delegate bounded subtasks, accept handoffs, preserve origin references and integrate verified results.
7. **Accountability:** record actions, inputs, model/tool invocations, evidence, outcomes, failures, checkpoints and independent review results.
8. **Improvement:** learn only from eligible, traceable outcomes; test proposed changes; obtain Risk review and the required owner/Commander approval before activation.

## 5. Agent operational contract

Every agent implementation and task type must make the following explicit:

- immutable employee identity, role mandate and task eligibility;
- objective, acceptance criteria, required inputs and permitted output schema;
- runtime, model assignment/routing policy and deterministic fallback conditions;
- private memory and workspace boundaries;
- skills, tool contracts, authorization scope and resource limits;
- task claim, run identity, execution loop, checkpoint and resume semantics;
- communication, delegation and handoff lineage;
- source/evidence provenance and freshness status where relevant;
- independent verification route and receipt linkage;
- terminal states, retry/exception handling and owner escalation;
- execution history, metrics and measurable acceptance evidence.

For each business workflow, the acceptance test must prove the actual task-to-tool-to-artifact-to-verifier path. A green UI, a role prompt, a mocked tool manifest or an isolated unit test is not enough to claim a live operational capability. Synthetic end-to-end fixtures are useful for control-flow and safety testing, but must be labelled synthetic and cannot establish live source truth or production capability.

## 6. Business Capability Layer

Finance is the first proving domain, not the permanent product boundary. The Business Capability Layer must support additional real-world task domains through reviewed, least-privilege capabilities while preserving the same task, evidence, permission and independent-review contracts. The initial capability portfolio is:

| Capability area | Initial operational scope |
|---|---|
| Research and intelligence | Public-source discovery/capture, timestamped provenance, company and market research, evidence-gap reporting |
| Financial analysis | Financial-statement analysis, deterministic calculations, scenario sensitivities, forecast evaluation and uncertainty reporting |
| Risk and verification | Artifact integrity, source lineage, independent recalculation, claim-review workflow and approval gating |
| Software development | Repository inspection, scoped code changes, tests, review preparation and deployment recommendations; deployment itself remains approval-gated |
| Data management | Import, validation, transformation, lineage, retention controls and reproducible outputs |
| Workflow automation | Owner-approved routines, task queues, reminders, retry/resume and exception routing |
| Operations and monitoring | Service health inspection, bounded incident diagnosis, audit trails and owner-facing status reports |
| Customer operations | A future capability only; no customer-facing action authority is implied by this roadmap |

Non-finance capabilities should be added or composed when real-world task needs justify them, using reviewed adapters and the same least-privilege, evidence, independent-review and approval standards. A new domain must not silently broaden data access or permissions.

Each capability must declare inputs, tools, output schema, evidence requirements, independent verifier, execution budget, retry policy, approval tier, failure states and measurable success criteria.

## 7. Four autonomy levels

Autonomy is a measure of workflow independence, not permission to bypass policy or owner approval.

| Level | Operating standard | Acceptance boundary |
|---|---|---|
| **L1 — Assisted employee** | Understands tasks, researches, reasons, drafts plans and recommends actions. | Human directs and performs/approves execution; evidence and limitations remain visible. |
| **L2 — Operational employee** | Claims an assigned task, uses permitted tools, writes its deliverable, verifies the result, records evidence and checkpoints, and resumes within the tested runtime. | Accepted only for the exact role, task type, runtime and workflow tested. A synthetic test proves plumbing, not real-world quality. |
| **L3 — Autonomous department** | Coordinates multiple employees, runs approved recurring workflows, monitors objectives and handles routine exceptions within explicit budgets and policies. | Requires durable scheduling/queue recovery, measured reliability, bounded resource controls, auditability and approved commissioning. |
| **L4 — Governed AI organization** | Coordinates departments against owner-set objectives, proposes priorities/resource allocations, detects opportunities and recommends strategic changes. | Strategic and high-impact authority remains with the human owner. L4 does not mean unrestricted autonomous operation. |

## 8. Authority and approval matrix

The following remain outside autonomous employee authority:

- **Real-money trading or financial transactions:** prohibited as autonomous actions. No broker execution or autonomous order placement.
- **Production deployments:** require explicit owner approval and release checks.
- **Security, identity, permission, credential or account changes:** require explicit owner approval.
- **External communications or commitments:** require explicit owner approval before sending or publishing.
- **High-impact financial, legal, compliance or customer decisions:** agents may research and recommend; the owner retains the decision.
- **Destructive data operations, exports or retention changes:** require an explicit scoped approval.
- **Evolution activation:** proposals remain inactive until independently reviewed and approved under the relevant policy.

A task's successful completion is not an approval for a subsequent high-impact action. Tool access must remain least-privilege, scoped to the assigned job and auditable.

## 9. Current implementation maturity — 10 December 2026

The repository has a substantial operating foundation, but the whole roadmap is not complete.

### Verified integrations after the charter baseline

- **PR #477 — Entity Core positive owner-review click-through [MERGED as `16352b578e68ac54f252a153b47a35911b818ce5`]:** the built application was exercised with a synthetic authenticated session and synthetic Data Scout evidence. The test submitted an owner disposition through the actual Entity Core panel and verified that its append-only, browser-local record survived page reload without duplication. This does not establish production Neon Auth behaviour, account-wide/cross-device sync, source truth or publisher authenticity.
- **PR #478 — Entity Core v4 cohort complexity correction [MERGED as `eef9c938ee35b6a411fd6f1ed00ee0fb1c6a60d8`]:** omitted or invalid task complexity now stays `unclassified`; it cannot silently use the `routine` evidence cohort. The change does not alter Model Centre scoring.
- **PR #481 — Entity Core real-source Data Scout→Risk capture [MERGED as `578fbe78aea255dd605c9f918a6113de02fb4316`]:** one built-app acceptance retrieves the SEC EDGAR Apple Inc. Form 10-K filing index through the same-origin public-page reader, persists excerpt/hash and separate search/page retrieval timestamps, and links the source memory to the exact Data Scout task and invocation-bound Risk provenance receipt across same-profile reload. Search inputs are fixed test leads. This accepts metadata/provenance handling only; publisher authenticity, claim truth, independent corroboration, source independence, content reuse rights and real-source owner disposition remain open.
- **PR #485 — Node Agent OS real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `8356ec970a95b09fd3ab25991db4518597bab5e1`]:** Data Scout retrieved the real RBI Payments Regulatory Board release through its registered allowlisted source adapter; Risk verified source/evidence integrity and invocation lineage; Quant ran an exact Commander-supplied hypothetical sensitivity; a second Risk task verified the Quant artifact/calculation. The RBI source remained contextual evidence and did not supply the numeric base. Evidence, artifacts, calculation and both receipts survived SQLite close/reopen. Search discovery and model actions were fixed deterministic test inputs, so this is bounded real-page execution/review plumbing, not model reasoning quality or claim-truth acceptance.
- **PR #486 — Node Agent OS abrupt-process-loss recovery [MERGED as `b2a0bbeaec71ba5756f4f20609b6265e9249b06b`]:** a separate child process was killed with operating-system `SIGKILL` after committing a task tool checkpoint. After lease expiry, a fresh process reopened the same SQLite database and resumed the task without repeating the completed search invocation. Dedicated acceptance, full CI, browser/account checks and CircleCI passed. This does not establish host power-loss, disk-corruption, cross-device or hosted-worker recovery.
- **PR #490 — Browser Agent OS real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `15a8b8183f350c4a5dd2a423e75dd8555afa90f4`]:** the owner-approved manual research path retrieved the SEC EDGAR Apple Form 10-K filing-index page through the production same-origin reader, persisted the exact source evidence and Data Scout artifact, and passed a separate invocation-bound Risk integrity review. Quant then executed a deterministic three-case sensitivity from explicit Commander-supplied hypothetical inputs; the SEC index remained contextual evidence and did not supply the numeric base. A second Risk task independently recalculated the stored result and verified the Quant artifact/calculation hashes. Both Risk receipts, tool/run lineage and artifacts survived same-profile IndexedDB reload. Search and model outputs were deterministic qualification inputs; this proves bounded execution/review/recovery, not claim truth, publisher authenticity, source independence, reuse rights, model quality or investment merit.
- **PR #491 — Entity Core real-source Data Scout→Risk→Quant→Risk workflow [MERGED as `aef1f990f578b9e8cb8474aa7731e8bd9e37c117`]:** Entity Core's built Finance & News flow retrieved an SEC EDGAR Apple FY 2026 fourth-quarter Form 8-K exhibit through the production same-origin page reader, persisted its bounded excerpt/hash and separate date/retrieval provenance, and linked Data Scout's exact source output to a Risk provenance receipt. Quant completed the registered instrument-analysis step using the captured evidence and explicit provider limitations; market data and historical prices were unavailable, and forecast status remained `abstain`. A separate Risk Auditor review verified Quant's exact invocation/output integrity. The source/task/Risk lineage survived same-profile IndexedDB reload. Search and instrument metadata were fixed test inputs; no live quote or price history was included. This does not establish issuer-claim truth, publisher authenticity, independent corroboration, source independence, content-reuse rights, forecast skill or broad all-role L2. Post-merge main validation on `aef1f990f578b9e8cb8474aa7731e8bd9e37c117` passed GitHub CI, isolated Function packaging [48361909495](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909495), browser/auth/account regression [48361909262](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48361909262) and CircleCI [workflow/job](https://app.circleci.com/workflow/dacc5da0-6e1e-4a88-adb7-8aadaf7af679/job/8715f45b-f482-4025-8df1-bd9584a3d183).
- **PR #495 — Entity Core adjacent issuer/period context binding [MERGED as `09bac9e96095fbf6ea81ec20fb7aab582305b8f8`]:** the real SEC EDGAR Apple FY 2026 fourth-quarter Form 8-K exhibit now yields one source-bound quarterly revenue candidate only when the immediately preceding sentence in the same paragraph supplies matching issuer and reporting-period context. The structured Entity Core issuer hint, context sentence and captured excerpt are hash-bound, preserved with the illustrative sensitivity, and independently re-extracted/recalculated by Risk. Forecast generation remains `abstain` because market prices and validated forecast inputs are unavailable. This accepts the tested extraction and arithmetic path only; claim truth, publisher authenticity, source independence, event-date accuracy, reuse rights and forecast skill remain unassessed.
- **PR #496 — Entity Core registered domain identities in captured-value comparison [MERGED as `6f74be561735f298dfd4097130029fdea34bd515`]:** captured source hostnames are enriched from the existing curated finance-source registry, known host aliases are grouped under canonical organization labels, unregistered hosts are counted, and Risk recomputes the metadata and receipt independently. Legacy comparison receipt verification is retained. The report labels this as hostname mapping only; claim truth and source independence remain `not_assessed`. This is not publisher authentication, ownership verification, legal reuse clearance or independent corroboration. Exact PR-head GitHub CI [48532264146](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264146), browser/account checks [48532264271](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264271), signed-in Entity Core owner-review acceptance [48532264152](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532264152) and CircleCI [workflow/job](https://app.circleci.com/workflow/4a6fa4ba-aacf-4e07-ae7e-8485eec95eed/job/8a183cf8-3bf0-44f0-86b8-18d24f832d53) passed before merge. Post-merge main validation also passed: GitHub CI [48532934195](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934195), browser/auth/account regression [48532934211](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48532934211) and CircleCI [workflow/job](https://app.circleci.com/workflow/063ca6fe-74f9-4045-9814-cec925a84961/job/3fd331e7-d039-437c-98a4-cef7e1fa5ce8). The Function bundle/checksum were published as a build artifact only; no worker or production service was activated.
- **PR #498 — Entity Core comparison-to-capture chronology links [MERGED as `493fb7865e7b6eab990e66b1cf7d3688d4b23071`]:** each captured-value comparison source now references the original accepted-source index of its numeric candidate(s). The owner-facing research report joins this source index to the separately Risk-verified source-date lineage and displays the source title, excerpt hash, original URL, unverified search/publisher publication metadata, retrieval timestamp and resolved/canonical URL metadata beside the compared values. Event dates remain unextracted and source rights remain unassessed. Risk independently recomputes candidate extraction, comparison links and receipt hashes, rejects tampered indices, and retains compatibility with identity-registry and older pre-registry receipts. Exact-head GitHub CI [48535213187](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213187), browser/auth/account regression [48535213039](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213039), signed-in owner-review click-through [48535213429](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535213429) and CircleCI [workflow/job](https://app.circleci.com/workflow/e8f46a3f-d073-452e-88f6-16089326ad0d/job/91736cfe-f01c-45ae-97a4-c765ff13ad75) passed before merge. This is traceability, not claim verification or source-independence evidence. Post-merge main validation passed: GitHub CI [48535848652](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848652), browser/auth/account regression [48535848580](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48535848580) and CircleCI [workflow/job](https://app.circleci.com/workflow/0f78b6d8-8c5e-4816-b8ae-879a23ed86c9/job/b74455a9-a1b6-4e4e-a9c1-d0dd52dd6330). The isolated Agent OS Function bundle was published as a build artifact only; no worker or production service was activated. See the [Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md) for the exact evidence boundary.
- **Android foreground execution lineage:** PR #171 merged the allowlisted, user-approved Android foreground task runner; PR #173 merged the optional Termux local Model Centre bridge; PR #189 added 30-second canonical lease heartbeat/fencing. The companion remains candidate-pinned and foreground-only. Lease heartbeats renew ownership but are not ordered progress checkpoints. The debug APK build is automated; physical-device acceptance, candidate environment matching and cross-device recovery remain open. Background execution remains disabled.
- The detailed current acceptance, exact-head/mainline verification and unresolved gates are maintained in the [Digital Workforce Acceptance Matrix](DIGITAL_WORKFORCE_ACCEPTANCE_MATRIX.md).


| Roadmap phase | Current evidence | Status |
|---|---|---|
| 1. Six-role foundation and shared architecture | Entity Core, Universal Agent Runtime, six role identities, task/handoff contracts, Model Centre and separate runtime stores exist. | **Foundation established; ongoing hardening** |
| 2. Independent tool execution | Node Agent OS has a bounded real RBI Data Scout→Risk→Quant→Risk path (PR #485) and process-kill recovery (PR #486), plus invocation-bound verified-deliverable outcome reporting (PR #512). Browser Agent OS has a bounded real SEC Data Scout→Risk→hypothetical Quant→Risk path (PR #490), plus its own IndexedDB-sourced invocation-bound outcome report (PR #517). Entity Core has a bounded real SEC Data Scout→Risk→Quant analysis→Risk path (PR #491), plus its own authenticated-account/canonical-task-linked step-level outcome report (PR #520). PR #511 preserves publisher-declared byline/site metadata as unverified attribution in Node and Browser. The six-role end-to-end Node and Browser missions remain synthetic acceptances (PR #451/#460). | **Partial; each runtime now reports its own bounded outcome evidence, but broad all-six-role/all-task L2, host/device recovery, factual claim truth and real model-quality evidence remain open** |
| 3. Persistent memory and workspaces | Node private workspaces survive tested process SIGKILL/reopen; PR #486 also proves Data Scout task checkpoint resume after an abrupt process kill and lease expiry. Browser workspaces survive reload/fresh Worker; Entity Core workspaces survive tested IndexedDB and process-recovery paths. | **Runtime-specific process/reload recovery accepted; host-power-loss/device-loss/cross-device recovery remains open** |
| 4. Department collaboration | Commander mission planning/readiness, specialist delegation, verified handoffs, Risk review and Evolution governance exist in selected Node, Browser and Entity Core workflows. The six-role Node and Browser mission acceptances use synthetic inputs. | **Bounded collaboration established; real department autonomy not accepted** |
| 5. Real-world business capabilities | PR #485, #490 and #491 qualify one bounded real-page workflow in each execution runtime. PR #495 adds same-paragraph issuer/period context binding and Risk re-extraction; PR #496 adds curated domain labels; PR #498 links comparison values to exact captured pages and source chronology; PR #511 preserves publisher-declared author/site metadata as unverified attribution. PRs #512, #517 and #520 add separate Node, Browser and Entity Core invocation-bound outcome projections; Entity Core counts verified work only at specialist-step granularity after canonical account-task linkage. These are provenance, integrity-lineage and outcome-measurement capabilities, not claim-level corroboration. | **Partial; publisher authenticity, document authorship, source independence, claim truth, reuse rights, production model quality, owner-reviewed factual outcomes and broad business execution remain unproven; capability catalogue entries do not imply execution authority** |
| 6. Continuous monitoring and recurring tasks | Foreground/browser runtimes, durable checkpoints and an isolated worker bundle build exist. No production worker, trigger or recurring schedule is commissioned. | **Not accepted** |
| 7. Evaluated learning and bounded self-improvement | Eligible failure evidence, Risk-reviewed/Commander-approved inactive doctrine and descriptive before/after cohort evaluators exist in separate runtime ledgers. PR #512 (Node), #517 (Browser) and #520 (Entity Core) now report runtime-owned outcome and Risk receipt lineage separately. These reports do not establish causal learning improvement. | **Governance and per-runtime outcome reporting established; measured improvement and causal attribution remain unproven** |
| 8. Autonomous organizational management | No department has passed the real-work, reliability, monitoring and resource-control gates required for commissioning. | **L3/L4 not achieved** |

### Explicit evidence limits

- PR #451 accepts one **synthetic Node Agent OS six-role mission** with four distinct invocation-bound Risk receipts; it does not prove all six roles perform real permitted work.
- PR #460 accepts one **synthetic Browser Agent OS six-role mission**, with separately attributed deliverables, Risk receipts and governed Evolution review. It does not establish live-source quality or real model quality.
- PR #454 adds the Node Agent OS append-only SQLite owner-disposition ledger. PR #462 adds a separate Browser Agent OS append-only, IndexedDB-local owner-disposition ledger; Browser decisions are excluded from cloud snapshots. PR #463/#466 add the separate Entity Core account-bound, browser-profile-local service and UI. All three records are human review positions bound to source and Risk lineage—not claim truth, source independence, legal reuse clearance or Quant approval. No runtime ledger is merged into another.
- PR #463 adds Entity Core's own account-bound, append-only owner-disposition service; PR #466 adds its owner-facing review interface, persisted Data Scout source-manifest checkpoint and exact source-memory binding. Entity Core records remain in its local browser-profile store; signed-in account identity is checked, but records are not synchronised across devices. Each source must match exactly one saved Entity Core research memory also referenced by the task and passing Risk receipt. This is human review—not claim verification.
- PR #477 adds synthetic positive-path browser acceptance for that Entity Core owner-review interface: a synthetic authenticated session can submit a rationale-gated owner disposition, and the local append-only record survives page reload. Production Neon Auth and real-source owner review remain open; the test does not prove source truth or cross-device persistence.
- PR #478 keeps absent or invalid Entity Core task complexity unclassified for Model Centre v4 cohort evidence. This prevents routine task records from entering an unclassified request and preserves the shared evidence contract.
- PR #495's issuer/period extraction is constrained to the adjacent previous sentence in the same paragraph and binds the context and structured entity hint by hash. It proves that the captured numeric candidate is scoped to the tested issuer/period context; it does not prove the claim itself.
- PR #496's registered-domain labels are curated hostname mappings only. Multiple URLs, hostnames or registered organization labels must not be presented as independent publishers or corroborating truth without separate evidence for document authorship, ownership/editorial relationships and claim-level agreement. Risk and the UI keep `claimTruthStatus` and `sourceIndependenceStatus` unassessed.
- PR #498's comparison capture links are references to exact entries in the Risk-verified source-date lineage, not verification of the reported dates themselves. Search-provider and publisher-page publication metadata remain unverified; the event date is not extracted and content-reuse rights are not assessed. Claim truth and source independence remain unassessed.
- PR #481 accepts one real SEC filing-index metadata/provenance capture in Entity Core. PR #485, #490 and #491 extend the Node, Browser and Entity Core paths respectively through real SEC/RBI page retrieval, Data Scout evidence, an independent source Risk review, a bounded Quant stage and a separate Quant Risk review. In Browser and Node, scenario values are explicit Commander-supplied hypothetical inputs; in Entity Core, Quant abstains from forecast generation because market data are unavailable. Search discovery/model actions remain deterministic qualification inputs. None of these acceptances establishes search quality, publisher authenticity, source independence, claim truth, legal reuse rights, investment merit or model reasoning quality.
- PR #486 accepts process-level Node recovery after `SIGKILL` and lease expiry by resuming from the committed SQLite checkpoint. Host power-loss, disk-corruption, cross-device and hosted-worker recovery remain unproven.
- Android PRs #171, #173 and #189 integrate a user-approved foreground device runner, optional phone-local Termux model bridge and canonical lease heartbeat/fencing. This is a debug/candidate path only: no physical-device acceptance, background worker or production deployment is claimed. A 30-second lease heartbeat is not a resumable progress checkpoint.
- Entity Core, Node Agent OS and Browser Agent OS keep separate authoritative stores and private memory. No cross-runtime ledger merge is implied.
- Workspace recovery evidence is limited to the exact tested SQLite process restart, IndexedDB page reload/fresh Worker and Entity Core recovery paths. Host power-loss, cross-device and commissioned hosted-worker recovery remain unproven.
- Search/page capture, hashes, source allowlists and Risk integrity receipts do not establish publisher authenticity, claim truth, editorial independence or permission to reproduce/reuse content.
- Model Centre readiness benchmarks and descriptive cohort reports do not establish factual accuracy, forecast skill, causal model improvement or qualifying real settled-task cohorts.
- Synthetic tests establish tested control-flow and safety invariants only. They must not be represented as live-market or production acceptance.

## 10. Immediate implementation order

1. Complete a real UX Intelligence news-research workflow that can consume Data Scout captures only after the exact child task has passed invocation-bound Risk review. Preserve the independent workspaces, authority boundaries and evidence lineage in each runtime.
2. Expand real permitted L2 acceptance across all six roles and registered work units in Node Agent OS, Browser Agent OS and Entity Core. Exercise blocked/rejected, role mismatch, missing permission, stale evidence, cancellation, retry, interruption and recovery; report task completion separately from verified deliverables/steps.
3. Prove host-loss and cross-device reconstruction of account task context, checkpoints and permitted workspace records. Current Entity Core and Browser outcome reports are local to the browser profile; their canonical-account/task linkage is not proof of cross-device completeness.
4. Validate Model Centre v4 on eligible real settled-task cohorts, publishing sample sizes, cohort definitions, latency, reliability, calibration and limitations. Keep recommendations advisory; Evolution remains governed until measurable causal improvement is independently demonstrated.
5. Prove free-tier resource limits, foreground Android acceptance, restart/resume, lease fencing, quotas, monitoring, escalation and stop controls. Keep background workers, recurring production schedules and Android background execution disabled until separately approved.
6. Only after the preceding gates, commission bounded L3 departments. Treat L4 as a governed, owner-directed target rather than a current capability.

## 11. Completion rule

A roadmap item is complete only when its required production or test environment, exact role/task/runtime scope, inputs, tools, persisted artifacts, independent verification, failure handling, security boundaries and acceptance checks are all documented and pass. A merge is not equivalent to deployment; a deployment is not equivalent to commissioning; a working synthetic workflow is not proof of live-source quality. Report each separately.



## PR #501 — explicit claim-assessment boundary — 10 December 2026

PR #501 is merged to `main` as `0cfe262ea65d814793e95fff74eb66eac784cacd`. Entity Core now attaches a Risk-recomputable, machine-readable claim assessment to each captured-value comparison scope. The status distinguishes single-source-only, matching-but-unverified values, cross-source value conflicts and within-source conflicts.

The assessment does **not** claim that matching values are independent corroboration. Corroboration, publisher authenticity, document authorship, source independence, claim truth and content-reuse rights remain explicitly `not_assessed`. Publication and event chronology remains source-reported/unverified, while retrieval time is kept separate. Risk re-extracts the comparison and assessment, rejects tampered status fields and retains compatibility with previous PR #498 capture-lineage receipts.

This improves evidence classification and accountability; it is not source authentication, legal reuse clearance, independent corroboration or a financial recommendation. PR-head GitHub Actions and CircleCI passed. Post-merge mainline GitHub Actions and CircleCI were still running when this checkpoint was recorded. No worker, trigger, permission, external-write or trading authority was activated.



## PR #502 — Business Capability Layer accountability enforcement — 10 December 2026

PR #502 is merged to `main` as `ce159f75f35a0fcfced0adce998a15a60779aced`. The shared Business Capability Layer now exposes a strict resolver for each runtime's unique work-unit/accountable-agent tuple. Node Agent Runtime checks the mapping before model inference; Browser Agent OS rechecks it at the local tool-execution authorization boundary. Missing or ambiguous mappings fail closed. Commander receives only an internal mission-coordination capability; Evolution receives only its distinct advisory learning-review assignment.

This resolver enforces organizational accountability, not permission. It does not authorize models or tools, bypass runtime permissions, change Entity Core's registered-executor role checks, merge private memories or enable external actions. PR-head GitHub Actions and CircleCI passed; post-merge checks on the current main head are recorded as pending until complete.

**Updated acceptance boundary:** this closes a bounded BCL accountability gap in Node and Browser; it does not establish general all-six-role L2, real-work department autonomy or recurring operation.


## Owner claim-disposition acceptance boundary — 10 December 2026

The owner-disposition workflow now exists independently in Node Agent OS, Browser Agent OS and Entity Core. Node uses its own SQLite ledger (PR #454); Browser Agent OS uses its own append-only IndexedDB ledger and Mission Control panel (PRs #462, #468 and #471); Entity Core uses its own current-account-checked, Risk-lineage-bound append-only service and owner panel in local IndexedDB (PRs #463, #466 and #477).

These ledgers are not shared. Browser and Entity Core owner history is local to the current browser profile and is not synced across devices. Entity Core's positive owner-review browser acceptance exercises a synthetic authenticated session and synthetic evidence; this does not establish production Neon Auth acceptance. Node's SQLite ledger is owned by its runtime and must not be mistaken for a central account ledger.

An owner disposition records a human review position only. It does not establish claim truth, source independence, publisher authenticity, document authorship, reuse rights or Quant approval. Those evidence dimensions remain independently assessed or not_assessed. Cross-device durability, account portability and any server-backed owner-history persistence require separate design, security review and acceptance; no cross-runtime ledger merge is authorized.

## PR #505 — Entity Core BCL executable-handler accountability — 10 December 2026

PR #505 extends the shared Business Capability Layer to the currently executable Entity Core handlers. The catalogue contains thirteen versioned business capabilities and now rejects duplicate runtime/work-unit assignments or more than one accountable owner for a work unit. Entity Core's executable owner-assistance, code-assistance and local task-history handlers have explicit Commander assignments; an unassigned future executable handler fails closed. This is organizational accountability only; runtime permissions and user-opt-in gates remain authoritative.


## Mainline continuation checkpoint — PR #510 and PR #511 — 10 December 2026

**Verified main commit:** `9e8664007cabd484b3ec48355a6d29a99eb0a365`.

### PR #510 — Node Agent OS task-intake accountability [MERGED]

PR #510 is merged as `824bc48b8179812a28b1521a0d3a397b41bc08a2`. Node Agent OS now applies the Business Capability Layer's runtime/work-unit/accountable-agent mapping before persisting root or delegated tasks. Role-appropriate defaults are explicit for Commander mission planning, Data Scout finance research, Quant financial calculation, Risk review and UX audit. Mismatched or unregistered work units fail closed; Evolution remains advisory and is not admitted to the ordinary specialist queue. The recurring-schedule dispatch path also validates the target specialist and work-unit mapping before creating a task.

This is task ownership enforcement, not a grant of tool permission or proof of scheduled operation. Existing model/tool authorization, independent Risk review and owner approval remain in force. It does not activate recurring schedules, background workers or external actions.

### PR #511 — publisher-declared attribution provenance [MERGED]

PR #511 is merged as `9e8664007cabd484b3ec48355a6d29a99eb0a365`. Node and Browser source-capture paths now preserve bounded page-declared author/byline and publisher/site metadata where available. The values are normalized, deduplicated and bounded; missing metadata remains `not_reported`, while present metadata is labelled `self_declared_unverified`.

This is provenance enrichment only. Page metadata does not authenticate a person, publisher, document or claim; it does not demonstrate editorial independence, source independence, claim truth or reuse rights. Search leads and excerpts remain subject to the existing source allowlist, Risk review and owner approval boundaries.

**Validation note:** the original PR head's CircleCI check failed and its GitHub CI run was cancelled; the Browser smoke succeeded. The merged main commit subsequently passed the available DarkFinMo CI and CircleCI checks. The merge-commit check is the relevant mainline validation and must not be confused with a fully green original PR-head run.

### PR #512 — invocation-bound workforce outcome metrics [MERGED]

PR #512 merged to main as `12d32204fe9d52e51bfd010412c87aecb5d768f7`. It adds a bounded, read-only Node Agent OS performance sample that distinguishes completed deliverables from deliverables with the exact invocation-bound Risk receipt accepted by Commander closeout. It separately reports Risk review task completion, verifier invocations and passed/failed receipts, and flags bounded samples that may be truncated. Browser Agent OS and Entity Core still require separate source-owned adapters; their stores are not combined into a cross-runtime ledger.

The first PR head failed one report-test assertion because the aggregate was read from the wrong response path; the test was corrected at head `143b3d26966639b23fadc5f2d019fc2955b9c75b`. Corrected exact-head GitHub Actions passed the full test/typecheck/build/server smoke/browser regression and isolated Function package workflows; CircleCI passed. Post-merge mainline GitHub Actions (including the 1,749-test/typecheck/build/server-smoke job and isolated Agent OS Function package) and CircleCI all passed on the exact merge commit. A passed task status alone is not counted as verified delivery. This metric proves task-to-review receipt lineage and integrity disposition, not claim truth, model quality or financial outcome quality.

**Updated next implementation order:** (1) finish and validate invocation-bound outcome reporting; (2) add equivalent source-runtime-owned outcome projections for Browser Agent OS and Entity Core without merging private ledgers; (3) complete a real UX Intelligence news workflow that can consume only Data Scout work after exact child Risk verification; (4) qualify cross-device task/workspace reconstruction and host-loss recovery; (5) prove physical Android foreground acceptance and free-tier resource/restart limits; (6) only then consider owner-approved recurring L3 departments. The existing eight-phase roadmap and authority gates remain unchanged.


## Mainline continuation checkpoint — PR #517 and PR #520 — 10 December 2026

**Verified main commit:** `b970b665beb7a877bb24f0f8ff5d325708372ff3`. The three runtime-owned outcome reports now exist as separate read-only projections. This does not create a central mutable workforce ledger and does not replace Entity Core, Universal Agent Runtime, the six canonical roles, Model Centre or the finance-first product identity.

### PR #517 — Browser Agent OS invocation-bound outcome reporting [MERGED]

PR #517 is merged as `86cec1155bd1ab83541e660d734c9aee0680a41a`. Browser Agent OS now exposes a bounded `GET /performance/outcomes` projection from its own IndexedDB records. A deliverable counts as Risk-verified only when the exact completed target task/run/artifact and Risk reviewer task/run/artifact/tool invocation/terminal trace chain uniquely correlate and hashes/check dispositions match. The Mission Control display reports completed, verified and unverified deliverables, Risk task and receipt activity, ambiguous/invalid records and sampling truncation.

The report excludes task identifiers, objectives, source text and private memory from its aggregate. Browser records are not pooled with Node or Entity Core. A Risk receipt establishes integrity/reviewer lineage only; it does not prove claim truth, publisher authenticity, source independence, reuse rights, investment merit or model quality.

PR #517 exact-head DarkFinMo CI (including tests, typecheck, build, server smoke and browser regression), Android Companion, broader browser smoke and CircleCI passed. Post-merge GitHub Actions and CircleCI also passed on the exact merge commit.

### PR #520 — Entity Core account-bound verified step outcomes [MERGED]

PR #520 is merged as `b970b665beb7a877bb24f0f8ff5d325708372ff3`. Entity Core now exposes aggregate outcome reporting in its sidebar using only the currently authenticated account's canonical task ledger plus matching local Entity Core execution records. The join requires both canonical task ID and originating client task ID; canonical assignments, not local execution-plan claims, drive assigned-role counts. Canonical account tasks without a unique local browser execution context are reported separately.

Risk-verified counts are **specialist-step-level**, not parent-task-level. The report requires the target step, target tool invocation/hash, Risk record, reviewer tool invocation/hash and a unique completed Risk reviewer step trace to match the same task/run/step/account chain. Missing, rejected, duplicate, malformed or mismatched receipts are not counted as verified. Guest tasks and other accounts are excluded.

The Entity Core projection is bounded and aggregate-only. It reflects records in this browser profile and does not claim all-time or cross-device completeness. A passed Risk receipt does not establish source authenticity, source independence, factual/market-claim truth, investment merit or model quality.

PR #520 exact-head validation passed DarkFinMo CI including typecheck, full test suite, production build, built-server smoke, full browser regression and isolated Agent OS Function package check; signed-in Entity Core owner-review browser acceptance, broader browser smoke, Android Companion and CircleCI also passed. Post-merge DarkFinMo CI, Android Companion, broader browser smoke and CircleCI all passed on exact merge commit `b970b665beb7a877bb24f0f8ff5d325708372ff3`.

### Three-runtime measurement boundary

- **Node Agent OS:** PR #512 measures invocation-bound verified deliverables from its SQLite-owned task/artifact/Risk receipt lineage.
- **Browser Agent OS:** PR #517 measures invocation-bound verified deliverables from its IndexedDB-owned task/run/artifact/Risk receipt lineage.
- **Entity Core:** PR #520 measures Risk-verified specialist steps from account-canonical-linked, browser-local execution records.

These projections intentionally remain runtime-specific. Do not combine private ledgers, infer cross-device completeness, or treat an outcome count as factual truth or evidence of employee-level human-equivalent judgement.

**Updated next implementation order:** complete the real UX Intelligence ↔ Data Scout verified-research workflow; expand permitted real L2 acceptance across all six roles and task types; qualify host/device loss and cross-device workspace reconstruction; validate Model Centre v4 and Evolution with eligible, settled cohorts; then assess owner-approved recurring departments. L3 and L4 remain uncommissioned.

**Non-negotiable boundaries:** human owner remains final authority; no autonomous real-money trading; no paper trading; no paid always-on hosting dependency; no self-granted permissions; no unapproved external communications, security changes, paid resources or production deployments. A role is operational only for the specific job/runtime whose authorized execution, persisted deliverable, independent verification and measurable outcome have been demonstrated.


### PR #526 — read-only three-runtime workforce outcomes in Entity Core [MERGED]

PR #526 adds an Entity Core owner-facing outcomes panel that reads the Node Agent OS finance-only performance report, Browser Agent OS outcomes report and Entity Core's account-bound specialist-step report through separate read-only projections. It preserves each runtime's identity, generated time, sample size, measurement unit and bounded/unavailable warning; it does not pool the runtime databases, task content, private memories or raw evidence. The Node Android/Termux bridge exposes only the allowlisted bodyless GET for the Node report; Browser and Entity Core read their existing runtime-owned sources. Completed work remains distinct from Risk-verified work, and the panel does not treat a Risk receipt as proof of claim truth, source independence, publisher authenticity or investment merit.

PR #526 merged as `f398917cd0e4f50882409d33b01c57dda6b6c954`. Exact-head validation and post-merge validation passed DarkFinMo CI, TypeScript, repository tests, production build, built-server/browser checks, Android Companion and CircleCI. This is read-only observability, not an all-six-role acceptance result or cross-device storage upgrade.

### PR #526 — read-only three-runtime outcomes [MERGED]

PR #526 merged as `f398917cd0e4f50882409d33b01c57dda6b6c954`. Entity Core now provides an owner-facing read-only panel over the Node Agent OS performance report, Browser Agent OS outcomes and its own account-bound specialist-step report. The three projections preserve their runtime identity, timestamp, sample and persistence boundaries; private ledgers and task content are not pooled. Completed work is not conflated with Risk-verified work. The Android/Termux bridge to Node reporting is an allowlisted bodyless GET only. This supports operational visibility; it does not prove all-six-role L2, cross-device durability, factual truth or a shared mutable workforce ledger.

Exact-head and post-merge DarkFinMo CI, browser regression, Android Companion and CircleCI passed.

## PR #524 — staged UX Intelligence finance-news research — 10 December 2026

PR #524 merged to `main` as `cbc7fd8fdb69b7b91774ae248d6c609c8e497b00`. It implements one bounded Node Agent OS operational workflow in which UX Intelligence delegates source acquisition to Data Scout, then creates a Risk Auditor review child for the exact completed Data Scout deliverable, and only then consumes the verified source package into a finance-news brief.

The sequence is owner initiated and staged. The query is bounded and retained as task input; Data Scout must produce a persisted artifact and source facts; Risk must review that exact artifact; the parent yields/resumes at the child boundaries; and the UX consumption adapter rechecks the exact source-fact, retrieval-invocation, artifact-hash and Risk reviewer lineage. The Risk reviewer child is accepted only for the exact Data Scout sibling it reviewed. The legacy owner-supplied news triage path remains separate.

This is a bounded operational workflow, not an autonomous department. Risk checks recorded source and execution integrity only. Search leads remain unverified; official-page captures remain uncorroborated publisher claims. Publisher authenticity, document authorship, source independence, claim truth, event-date semantics, reuse rights and investment merit are not inferred from a passing receipt. No financial recommendation or trading action is produced.

**Post-merge validation:** [DarkFinMo CI](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48568841923) passed the full typecheck/test/build/server/browser sequence and isolated Agent OS Function package checks; [CircleCI](https://app.circleci.com/workflow/03640279-b8bb-4d34-9097-6251fbe112d8/job/704e70ae-51e2-4eef-8c17-c31383c8d869) passed on the merge checkpoint.

**Updated maturity:** L1 remains substantially present. L2 has improved for selected job/runtime combinations, including this specific Node Agent OS workflow, but broad all-six-role/all-task/all-runtime operational acceptance remains open. L3 and L4 remain uncommissioned. Next priorities are real-work L2 coverage and negative/recovery tests across all six roles, cross-device/host-loss recovery, Model Centre v4 settled-cohort validation, and free-tier quota/budget/stop-control acceptance. The owner remains final authority; no autonomous real-money trading, paper trading, paid always-on worker dependency or unapproved external action is introduced.


## Browser Agent OS Digital Workforce acceptance — PR #531 — 10 December 2026

PR #531 is merged to main as `c6998febf9f04257050e8d2c79c6783721b89f12`. Browser Agent OS now supports one bounded manual UX Intelligence public-news job that delegates exact source acquisition to Data Scout, waits for an independent Risk Auditor review of that exact child, and resumes UX consumption only when the persisted artifact/evidence/invocation/reviewer receipt lineage matches and passes. The flow uses the existing Browser task/checkpoint lifecycle, fixed same-origin free search/page-reader adapters, an approved finance/news allowlist and the existing canonical UX news tool binding.

This acceptance is bounded to that specific job. Search results and page extracts remain unverified; publication and retrieval times stay distinct; event dates are not inferred. Risk establishes execution and evidence integrity only, not source authenticity, factual truth, source independence or investment merit. The path is owner-initiated and manual-only: it does not enable a recurring worker, paid API, external write, financial transaction or trading permission.

Together with PR #524, the staged Node path now has a corresponding Browser Agent OS implementation. PR #529 adds a Node local Model Centre end-to-end regression test for the staged flow. This raises selected-job L2 evidence but does not complete all-six-role L2, cross-device recovery, Model Centre v4 quality validation or Evolution's causal improvement requirement. L3 and L4 remain uncommissioned.

**Authority remains unchanged:** the owner is final decision-maker; Entity Core, Universal Agent Runtime, six specialist identities and Model Centre remain distinct architectural components; no autonomous real-money trading, no paper trading, no paid always-on worker dependency, no self-granted permissions and no unapproved production deployment.


## PR #533 — six-role Model Centre identity provenance — 10 December 2026

PR #533 merged as `5f51972d85f5f6a60b55b54c1bbde1f3ed0fab2a`. Entity Core acceptance now exercises a scoped Model Centre inference through each of the six canonical roles and binds each call to the exact Entity Core runtime, role, authenticated account, task, execution run, step and selected provider. Handlers do not receive provider mutation or model recommendation controls. Evolution remains advisory and does not receive ordinary task/tool, trading, deployment or permission-management authority.

This validates identity and invocation lineage in the deterministic harness; it is not proof of factual reasoning, model quality, forecast calibration or broad all-work-unit L2. PR-head GitHub Actions [48584317263](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48584317263), CircleCI and post-merge GitHub Actions [48585197576](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585197576)/CircleCI passed.

## PR #534 — reauthorize Entity Core model inference at call time — 10 December 2026

PR #534 merged as `5538314b82d51c39534bb8ebfcd03add376cf50b`. Before each buffered or streaming Model Centre call, Entity Core now re-checks the current role status and the original Core execution authorization. A role paused or permission revoked after its task begins cannot start another model call. The runtime keeps the same selected-provider and task/run/step/account bindings and records a rejected inference attempt as failed.

PR-head Actions [48585582481](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585582481), Browser/account-isolation [48585589562](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48585589562), CircleCI, and post-merge Actions [48586483453](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48586483453)/[48586483435](https://github.com/mixmasti12-create/darkfinmo/actions/runs/48586483435) plus CircleCI passed.

**Maturity boundary:** the two PRs improve invocation provenance and the live authorization boundary; they do not confer new permissions or establish model quality, cross-device continuity, or all-six-role/all-work-unit L2.

## 11 December 2026 — operational acceptance checkpoint

PR #535 is merged as `e55c39abe15965bd01b9292a9b0da84894918c09`. Browser Agent OS now supports an owner-opted-in, foreground-only automatic news workflow that retains the verified UX Intelligence → Data Scout → Risk Auditor → UX Intelligence handoff. The exact merge commit passed GitHub CI, Browser smoke and CircleCI. This is a bounded lifecycle improvement, not an always-on news department.

The architectural foundation remains in place: Entity Core is central command; the Universal Agent Runtime provides execution and coordination; the six specialist roles remain distinct; Model Centre remains provider/model abstraction; and the Business Capability Layer maps runtime work units to accountable agents without granting permissions. Node, Browser Agent OS and Entity Core continue to own separate task, invocation, workspace and evidence stores.

**Maturity statement:** L1 assisted capability is substantially present. L2 is accepted for selected source-research, quantitative, Risk-review, UX/news, repository/service/document-review and coordination workflows, but not for every BCL work-unit tuple in every runtime. Evolution remains advisory and owner-initiated. L3 autonomous departments and L4 governed-organization autonomy are not commissioned.

**Remaining commissioning requirements:** broaden exact work-unit execution and independent outcome verification; demonstrate host/device-loss recovery and cross-device state portability; qualify Model Centre v4 with real settled cohorts and workload-specific standard/complex benchmarks; measure Evolution improvements independently; and demonstrate free-tier budgets, quotas, pause/stop, bounded retries, lease fencing, monitoring and restart/resume before recurring departments are considered.

The owner remains final authority. No autonomous real-money trading, paper trading, self-granted permission, unapproved external write, security change, paid always-on dependency or unapproved production deployment is authorized by this checkpoint. The operational rule remains: an agent counts as operational only for work it actually executes, verifies and evidences.
