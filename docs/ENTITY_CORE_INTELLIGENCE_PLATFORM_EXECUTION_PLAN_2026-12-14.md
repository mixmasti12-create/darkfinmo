# Entity Core Intelligence Platform — Execution Plan

**Plan version:** 1.1  
**Created:** 14 December 2026  
**Direction amendment:** 17 December 2026 — autonomous open-source operating model  
**Project:** Existing DarkFinMo repository and website only  
**Status:** Authoritative proposed execution order; implementation status must be re-verified against GitHub main on every run.  
**Primary product:** Entity Core, the intelligence platform inside the existing DarkFinMo website.

## 1. Product decision and north star

Entity Core is not a chatbot with six personas or a collection of dashboards. It is the owner-facing intelligence platform that accepts goals and questions, understands the situation, plans work, chooses or creates the specialist capacity needed, executes through permitted website capabilities, verifies evidence and results, and returns the useful answer or deliverable directly in the chat.

The target interaction is:

1. The owner writes a natural-language objective in the Entity Core chat.
2. Entity Core identifies intent, context, constraints, urgency and the expected deliverable.
3. Entity Core chooses an existing employee or creates a bounded temporary specialist when existing roles are insufficient.
4. Commander coordinates work through the Universal Agent Runtime and the Business Capability Layer.
5. Employees use approved local computation, website tools and public information sources.
6. Risk Auditor independently verifies material evidence, calculations, permissions and deliverables.
7. Entity Core presents the answer, results, files, citations, relevant uncertainty and next actions in the same chat conversation.
8. Entity Core retains task/evidence lineage and uses completed outcomes to improve future plans through the governed Evolution process.

The product should adapt to the work domain. Finance is the first proving domain, not the permanent limit of Entity Core. The architecture must support adding research, data analysis, document work, coding/review, operations and other capabilities without turning each new domain into a separate app or chatbot.

**Primary success criterion:** A user request produces a useful, inspectable result in the Entity Core chat—not merely a loading state, a task card, a tool log, a dashboard panel or a list of internal implementation details.

## 2. User requirements captured as durable decisions

- Keep one existing DarkFinMo website. Entity Core remains its central command surface.
- Treat Entity Core as an intelligence platform with planning, execution, research, tools, dynamic specialist creation, verification, memory and adaptation.
- Fix the current chat experience first: website searches and research must return their actual result in the chat transcript. Do not replace answers with noisy status objects or unrelated UI blocks.
- Keep six permanent core employees with distinct identities and accountability:
  - **Commander:** interprets objectives, plans, delegates, coordinates and publishes the verified result.
  - **Data Scout:** discovers information, reads sources, records source identity and timestamps, and prepares evidence.
  - **Quant Strategist:** performs reproducible calculations, modelling and scenario analysis; labels assumptions and uncertainty.
  - **Risk Auditor:** independently examines source integrity, calculations, permissions, deliverables and policy compliance; can veto.
  - **UX Intelligence:** ensures the requested deliverable is understandable, useful and well-structured; it is not a substitute for factual verification.
  - **Evolution Agent:** the meta-learning and controlled-improvement employee. It diagnoses failures and outcomes, proposes better plans, capabilities, employee templates and tests, and measures outcomes. It must not self-authorize changes or grant itself permissions.
- Permit Entity Core to create task-scoped specialist employees when a request requires expertise that the six permanent roles do not cover. The six core employees remain stable; temporary specialists do not replace or silently mutate them.
- Make Entity Core the owner of employee creation, assignment, coordination and lifecycle. No specialist can create authority for itself, evade Risk review or widen its permissions.
- Make the website-native path the default. Avoid requiring a separate Entity Core app, Termux, Device Runner, a paid model account or the user to operate multiple independent chatbots.
- Prefer local inference, deterministic local computation, open-source software, public web pages, RSS/Atom feeds and free public data sources. Avoid paid external APIs and mandatory user-supplied API keys.
- Do not promise that every external action can be performed with no interface at all. Public information retrieval can often use public pages and feeds; private accounts, authenticated data, purchases, messages, deployments, legal/financial commitments and physical-world actions require supported integrations and, where appropriate, owner approval. Internal website interfaces between modules are acceptable and are not the same as a paid third-party API dependency.
- Use transparent provider fallback, per-source timestamps, rate-limit handling and clear degraded-mode output. Never evade a source's terms, quotas, access controls or authentication requirements to claim a source is free.
- Do not introduce paid services, hidden recurring workers, real-money trading, broker execution or paper-trading.

## 3. Architecture to preserve

This plan extends—not replaces—the current architecture:

- **One DarkFinMo website:** one application and one owner experience.
- **Entity Core:** the central command/intelligence layer, owner chat, employee registry, capability discovery, planning, memory and governance.
- **Universal Agent Runtime:** canonical task lifecycle, plan/dependency execution, permission checks, invocation identity, progress, cancellation, evidence, checkpoints, verification and recovery.
- **Business Capability Layer:** typed, permissioned capabilities with explicit input/output contracts, executor assignments and failure modes.
- **Six permanent employee identities:** stable role IDs, private memory/workspaces, scoped tools and permission profiles.
- **Dynamic Specialist Factory:** controlled creation of temporary, task-scoped specialist identities from reviewed templates.
- **Model Centre:** model discovery, local model loading/attestation, provider-neutral inference routing, limits and quality evidence.
- **Independent execution/evidence stores:** Node Agent OS, Browser Agent OS and Entity Core keep their own task, evidence, invocation and private-memory boundaries. Entity Core coordinates but does not merge or impersonate their stores or receipts.
- **Shared governance primitives:** permission checks, audit events, evidence references, idempotency, leases/fencing, quotas and stop/pause controls.

Canonical lifecycle remains:

`Message → Intent → Task → Plan → Permission Check → Execution → Evidence → Independent Verification → Chat Deliverable → Outcome Review`

No UI status is a substitute for execution evidence. No synthetic fixture is a substitute for a real owner task. No hash/invocation receipt proves a claim is factually true.

## 4. Execution priority

Work should be advanced in this order. An independent stream may proceed in parallel after its shared contract is agreed; do not wait for the entire previous phase if dependencies permit.

### P0 — Make chat deliverables correct and useful (highest priority)

**Problem to solve:** searching from the website currently does not reliably produce the actual search/research answer in the chat screen. The screen instead shows unhelpful information. This is the first user-visible defect to resolve.

Implementation work units:

- Trace the entire request path from chat submission, intent classification and capability selection through tool invocation, result normalization, task completion and transcript rendering.
- Identify where the search result is produced, lost, stored outside the transcript, replaced by a generic status object, or not mapped back to the originating conversation.
- Define one canonical `EntityCoreChatResult` contract with:
  - a direct answer / summary suitable for the chat transcript;
  - the requested result payload or deliverable reference;
  - relevant source titles and URLs with retrieval/publication timestamps when supplied;
  - concise evidence and verification status;
  - uncertainty, missing-source and degraded-mode explanations;
  - task/trace references for inspection without exposing private implementation records.
- Return the result to the same originating chat turn. Keep progress updates short and temporary; do not leave internal tool traces, raw JSON, repeated cards or generic task metadata in place of the answer.
- Render long reports in readable sections with links and downloadable artifacts only when they exist. Summarize first; preserve full source/evidence inspection as a secondary detail.
- Make the transcript robust to streaming, retries, page reload and completion events arriving out of order. A stale result must not overwrite a newer conversation turn.
- Add tests for successful search, multiple sources, partial search, zero results, source timeout, malformed source, cancelled task, model unavailable, retry, reload and chat-turn ownership.
- Add a browser test which enters an actual research query through Entity Core and asserts that the useful answer appears in the conversation transcript, not only in a side panel or activity log.

**Acceptance:** a normal user can enter a search/research question, see a coherent result directly in the chat, inspect its sources and understand what was not verified. No empty transcript, internal status dump or false success.

### P1 — Provider-independent, free-first research and information access

- Audit existing research/search/page-reader integrations before adding anything. Reuse working same-origin page retrieval and source adapters where sound.
- Build a provider-neutral source registry for public discovery and page reading. Support interchangeable public/free search discovery, RSS/Atom, official issuer/regulator/government pages, public repositories and directly addressable public HTML pages where permitted.
- Prefer primary sources over aggregators for claims, filings, statistics and official notices. Use more than one independent source when the claim requires corroboration.
- Avoid API keys by default. Prefer public HTTP pages/feeds, standards-based public endpoints and existing no-key source adapters. Where a third-party API is the only viable route, make it optional and never a mandatory paid dependency.
- Do not hard-code one search provider. Maintain provider health, last success, request budget, source coverage and fallback order.
- Distinguish discovery result time, page retrieval time, publication time, event time and validation/check time. Do not infer unavailable publication or event dates.
- Preserve source rights and terms: accessibility does not imply redistribution permission. Store bounded excerpts and metadata where appropriate; link to the source for full content.
- Add safe request limits, domain/protocol restrictions, response-size limits, timeouts, caching with original retrieval timestamps, retry/backoff and source-specific failure reasons.
- Make the research result useful even when only partial evidence exists; label what is missing rather than silently filling gaps.

**Acceptance:** a search request can be answered through a working free/public-source path without a paid key; if a source fails, the system reports the failure and tries a permitted alternative. Source attribution and timestamps survive into the chat answer.

Public practitioner research, competitive benchmarking, source-rights review and free-tier verification for this stream must follow [the Public Practitioner Research and Safe Benchmarking Protocol](ENTITY_CORE_PUBLIC_PRACTITIONER_RESEARCH_PROTOCOL_2026-12-14.md). It is an evidence-gathering method—not permission to probe protected services, automate consumer subscriptions, reuse unlicensed code or introduce providers without validation.

### P2 — Entity Core as an intelligence and execution engine

- Use the Universal Agent Runtime as the single task execution lifecycle. Do not create a parallel hidden orchestration loop inside the chat component.
- Improve intent classification and task planning so Entity Core distinguishes simple answer, web research, multi-source investigation, calculations, document analysis, coding/review and workflows requiring approval.
- Plan against explicit expected deliverables, required evidence, allowed capabilities, employee assignments, dependencies, budgets and stop conditions.
- Resolve capabilities from a registry using task intent and typed contracts; avoid brittle keyword-only dispatch.
- Execute independent steps concurrently when their permissions and dependencies allow; impose bounded concurrency and time budgets.
- Stream meaningful progress to the same chat turn, while withholding incomplete results from final publication.
- Require read-back/verification of consequential outputs. Keep Risk Auditor independent from the employee whose work is reviewed.
- Treat unsupported work as a capability gap: explain the limit and produce a safe partial result; do not fabricate tool access or report completion without evidence.
- Add cancellation, pause, retry and interruption recovery to every relevant work unit. Preserve idempotency and task/run identity through retries.

**Acceptance:** Entity Core can plan and complete a multi-step Finance & News task and at least one non-finance task through the same governed runtime and chat result contract, without bypassing permissions or mixing runtime-owned stores.

### P3 — Dynamic specialist employee creation

Build a controlled employee factory managed by Entity Core.

- Keep six canonical core employees permanent.
- Create an on-demand specialist only when the planner identifies a genuine capability/skill gap that cannot be handled efficiently by an existing role.
- Instantiate from reviewed role templates rather than arbitrary unrestricted prompts. A specialist definition includes a scoped role mandate, task objective, allowed skills/tools, model policy, workspace/memory boundary, budget, timeout, supervisor, required reviewer and expiry condition.
- Give each specialist a unique execution identity and auditable task/run association. Dynamic employees must not impersonate core employees or use their private memory.
- Default to task-scoped ephemeral memory. Promote a reusable skill/template only after Evolution proposes it, tests demonstrate value and the appropriate owner-controlled review is completed.
- Enforce least privilege, maximum concurrent specialists, maximum depth of delegation, resource budgets and expiry. No recursive unlimited employee spawning.
- Commander remains accountable for the parent deliverable. Risk Auditor can veto the plan or a specialist result.
- Allow Entity Core to reuse safe reviewed templates for recurring categories of work; do not silently create permanent agents or persistent permissions.

**Acceptance:** a test request outside Finance creates one bounded specialist from an approved template, executes only its permitted tools, produces evidence, receives independent review and is closed/archived; attempts to self-expand scope or spawn unbounded children fail closed.

### P4 — Make the six core employees operational as a coordinated team

First prove the Finance domain, then generalize:

- **Commander:** task decomposition, specialist selection, dependency orchestration, progress, synthesis, final result and owner-facing accountability.
- **Data Scout:** source discovery, page extraction, source comparison, provenance, evidence ledger and clear distinction between retrieved and verified claims.
- **Quant Strategist:** deterministic finance calculations, sensitivity analysis, scenario ranges, assumptions, uncertainty and runtime-specific benchmark evidence; no broker or trade execution.
- **Risk Auditor:** independent source, calculation, permission and deliverable review with a visible pass/fail/veto reason. Integrity is not truth.
- **UX Intelligence:** report clarity, completeness, relevance, structure and accessibility-oriented review; exact output hash/evidence binding where used.
- **Evolution Agent:** post-task diagnosis, failure analysis, capability gap detection, experiment design, improvement proposals and outcome measurement. Evolution remains a separate owner-triggered terminal review until its own permission/lifecycle gates are accepted.

Do not mark a role “operational” because a profile, button or synthetic test exists. Record the exact role × task type × runtime × model profile × source class for each accepted work unit.

**Acceptance:** persisted work, invocation receipts, checkpoints, independent reviews and a useful delivered result exist for each in-scope role. Synthetic and real owner-run evidence are tracked as separate classes.

### P5 — Local-first intelligence and a genuinely low-cost operating model

- Prefer local browser inference when a supported model can be loaded and attested on the user's device. Keep model loading explicit, foreground and within device capability limits until further autonomy gates are accepted.
- Prefer deterministic local code for arithmetic, data transformations, schema validation, file parsing and other tasks that do not need an LLM.
- Maintain a provider-neutral adapter contract so open-source/local models and optional free providers can be changed without rewriting employee logic.
- Build a capability/model/source cost planner that ranks options by zero/low marginal cost, local availability, privacy, latency, quality and source suitability.
- Track actual request counts, bytes, runtime, model identity, memory footprint and free-tier quotas where measurable. Never claim a zero-cost result when hosting, bandwidth or device resources are being consumed but not metered.
- Use graceful fallback: local model → permitted free provider/source → deterministic partial result → clear limitation. Do not fall through to paid services.
- Respect free-tier terms, rate limits and fair-use policies. Do not scrape behind access controls, harvest credentials, create multiple accounts to evade limits, bypass paywalls or disguise traffic.
- Make paid APIs, paid models and paid hosting unavailable by default. No automatic upgrade, paid fallback or owner-billing action.
- Document hardware limitations honestly. A browser running on low-memory/mobile hardware cannot be guaranteed to perform every model workload locally.

**Acceptance:** routine in-scope work runs with no mandatory paid provider key, local deterministic capabilities operate without an LLM where suitable, and cost/limit status is inspectable. Unavailable capacity leads to a transparent fallback, not hidden spending.

### P6 — Evolution as a governed self-improvement process

- Capture completed outcomes, failed steps, user corrections and verified task quality in bounded evidence records.
- Separate observations from hypotheses, proposals, accepted changes and measured outcomes.
- Identify reusable skills, missing employee templates, weak prompts, brittle source adapters, UI failures and verification gaps.
- Generate controlled proposals containing evidence, expected effect, risks, test plan, rollback plan and resource/cost impact.
- Run offline or isolated regression/benchmark experiments. Compare against a documented baseline.
- Permit automatic application only for explicitly allowlisted, low-risk, reversible changes already covered by policy and tests. Everything else remains a proposal awaiting review.
- Evolution cannot grant itself permission, change production, change credentials, buy resources, deploy, alter model weights or rewrite Risk policy.
- Measure improvement only against independent settled outcomes; a passing synthetic test alone is not learning success.

**Acceptance:** Evolution identifies a supported improvement, explains its evidence, a separate reviewer validates it, and before/after results can be compared. No self-approval or permission escalation.

### P7 — Robustness, security, persistence and observability

- Add end-to-end trace correlation from chat turn to parent task, child tasks, employee invocation, tool result, evidence, Risk receipt and final answer.
- Make the chat resilient to empty results, long-running work, provider failure and browser reload.
- Test paused/revoked roles, missing tools, malformed/stale evidence, wrong account, wrong task/run, Risk veto, cancellation, timeout, duplicate execution and stale checkpoint writes.
- Preserve strict separation among Entity Core, Browser Agent OS and Node Agent OS private data and evidence.
- Verify browser-profile recovery, process-kill recovery, encrypted export/restore and cross-device boundaries. Distinguish automated multi-profile tests from real physical-device recovery.
- Add metadata-only diagnostic summaries; do not expose private prompts, credentials, raw private memory or sensitive source payloads.
- Maintain security review for domain allowlists, HTML parsing, downloads, user attachments, file handling, local model artifacts and tool authorization.
- Keep hosted workers, recurring jobs and Android background execution disabled until least-privilege identity, authenticated trigger, consent lifecycle, quota/stop controls, resource budget, monitoring and recovery are independently verified and explicitly commissioned.

**Acceptance:** errors are visible and recoverable, no unauthorized tool executes, results are replayable/inspectable through evidence references, and the exact tested runtime retains its own ledger.

### P8 — Finance-first proving ground and generalization

Finance is the first real operating domain, not a permission to trade.

- Finish the chat-visible Finance & News search/research flow.
- Verify instrument/source identification, filing/source timestamps, basic financial statements and explicit market-data availability.
- Quant outputs must be calculations/scenarios, not unvalidated price predictions or investment instructions.
- Risk review must identify unsupported facts and stale or conflicting sources.
- UX must produce a report that answers the owner's original question rather than a generic status summary.
- Commander publishes only after the required Risk gates.
- Evolution reviews completed work separately.
- After the Finance workflow is reliable, prove the same Entity Core planner/result path on a second domain such as public research or document analysis. Add capabilities through the registry and dynamic specialist templates.

**Acceptance:** one real, bounded finance research workflow and one real non-finance workflow produce visible chat deliverables, with exact evidence and limitation records.

### P9 — Final human-operated product acceptance (not an autonomy bottleneck)

This phase verifies the signed-in product experience and records first-hand user feedback after the relevant source-side work and automated checks are ready. It is not a prerequisite for safe scheduled engineering, public-source research, repository maintenance, tests, backups or other independently authorized operations.

Do not repeatedly ask the founder to sign in during implementation. Do not block independent coding, source inspection, public-source qualification, unit tests, mocked-auth browser tests, recovery tests or offline verification on this step.

At the end, request one owner-operated session in the production website:

1. The owner signs in and confirms the correct account/session.
2. The owner loads an approved browser-local model, if the tested path requires one; Entity Core verifies the actual model/runtime attestation rather than assuming that a selected model is loaded.
3. The owner submits a Finance & News research query through the website chat.
4. The owner confirms the complete useful result appears in the same chat conversation and that sources, timestamps, uncertainty and verification status are understandable.
5. Inspect the Commander parent task, Data Scout and Risk Auditor child tasks, Quant artifact/review, UX exact-report review, final Risk receipt and Commander publication.
6. Trigger Evolution separately after terminal completion and inspect its evidence-linked proposal and independent review.
7. Reload the website and confirm the answer and permitted evidence/task records remain available.
8. Run one non-finance task that uses a dynamically created, least-privilege specialist; verify the specialist expires/archives correctly.
9. Record actual owner feedback and defects. Do not claim owner acceptance until the owner explicitly confirms it.

**Acceptance boundary:** this session proves only the account-specific user journey and feedback recorded in that session. Routine T0/T1 work may proceed under the autonomous operating model without founder presence. Sensitive operations use the designated maintainer/steward approval path; prohibited actions remain disabled.

## 5. Parallel workstreams and dependency management

After the chat-result contract and task/evidence interfaces are reviewed, independent workstreams should proceed in parallel through isolated feature branches. Each merge remains subject to the release gates in section 8 and the autonomous risk tiers in section 10; do not write directly to main or bypass branch protection.

| Stream | Scope | Primary dependency | Expected output |
|---|---|---|---|
| A — Chat delivery | Transcript result pipeline, streaming, error states, rendering and browser acceptance | Chat result contract | Search and task results appear as useful chat answers |
| B — Research access | Provider-neutral public-source discovery/page retrieval, timestamps, fallback and provenance | Evidence/source contract | Free-first source results with inspectable evidence |
| C — Runtime intelligence | Intent planning, capability routing, dependency scheduling and task recovery | Universal Agent Runtime contracts | One governed execution path |
| D — Employee factory | Role templates, scoped specialist creation, private workspace, expiry and budgets | Runtime identity/permission contract | Safe on-demand specialist lifecycle |
| E — Core employee execution | Six distinct job contracts and Finance-first task acceptance | A–D shared contracts | Operational specialist deliverables |
| F — Local/free engine | Local model, deterministic tools, provider/cost routing, quotas | Model Centre and capability contracts | No mandatory paid key or paid fallback |
| G — Evolution | Evidence review, improvement proposals and outcome measurement | Task/evidence contracts | Controlled, measurable adaptation |
| H — Quality/security | Cross-stream integration, negative-path, recovery and regression gates | Shared contracts and completed slices | Verified release candidate |
| I — Practitioner research | Official documentation, public developer experiences, licence/terms review and controlled benchmark design | P1/P5 requirements and existing architecture contracts | Evidence-linked candidate experiments; no direct code copying or unauthorised access |

Parallelism is dependency-aware, not merely multiple PRs. Avoid concurrent edits to the same files or shared contract without an agreed steward. Integrate small changes through review, exact-head checks and regression testing. Default-branch integration is permitted only under the standing merge/release gates; manual production deployment is not authorized.

## 6. Execution cadence

The existing daily DarkFinMo continuation automation is the current development cadence, approximately 08:00 Asia/Kolkata. Each scheduled run must follow the Autonomous Open-Source Operating Model and:

1. Re-read this plan and inspect the latest GitHub main commit, open PRs, current exact-head workflow results and production deployment evidence.
2. Reconcile the live roadmap, Digital Workforce Charter, acceptance matrix, work-unit status, Entity Core checkpoint, continuation checkpoint and recovery instructions.
3. Review the current chat/search implementation and the most recent user-visible acceptance failure.
4. Select the highest-value unfinished work unit that can be advanced safely; prioritize user-visible defects and operational bottlenecks over low-value scaffolding. Make one substantive, measurable increment when safe; a small verified improvement is acceptable. Do not optimize for PR count.
5. Split independent implementation into separate branches/PRs where useful; do not create no-op PRs.
6. Run targeted tests and rely on exact-head GitHub Actions for repository-wide verification. Record running, passed, failed and unavailable separately.
7. Apply the standing merge rule above only when every applicable gate is green and the exact PR head/base remain unchanged; otherwise leave the PR open. After a merge, verify post-merge checks and Render's automatic deployment separately.
8. Update the plan/checkpoint only when the implementation, commit and required verification evidence justify the status change.
9. Proceed without founder presence for policy-authorized T0/T1 work. Route T2/T3 work to independent maintainer/steward governance; continue unrelated safe work while they wait.
10. Report exact main SHA, changed branch/PR, checks, production SHA if verified, acceptance changes, any maintainer/steward decision required, and the next work unit.

The ChatGPT automation is a daily development cadence, not continuous execution between runs and not a replacement for Entity Core's future durable scheduler/worker. The product-native scheduler remains a staged implementation target and must pass queue, recovery, stop/pause, quota, monitoring and free-tier budget acceptance.

### Sprint order

- **Sprint 0 — Triage and reproduce:** inspect and reproduce the chat search-result defect, map the request/result path and define the chat result contract.
- **Sprint 1 — Chat answer first:** implement the smallest end-to-end chat result fix; add a user-level browser acceptance test.
- **Sprint 2 — Free research foundation:** provider-independent public-source retrieval, safe page reading, timestamps and visible source evidence.
- **Sprint 3 — Runtime intelligence:** intent/plan/capability orchestration through the Universal Agent Runtime; improve bounded concurrency, progress and recovery.
- **Sprint 4 — Dynamic employee factory:** approved templates, isolated identity, least privilege, scope/budget/time limits and expiry.
- **Sprint 5 — Finance six-employee execution:** real-source bounded Finance & News workflow and independent verification; keep Evolution as a separate review.
- **Sprint 6 — Local-first and cost controls:** local models, deterministic tools, provider fallback, quota/limit enforcement and no-paid-fallback tests.
- **Sprint 7 — Evolution:** evidence-based improvement proposals, controlled experiments and independent before/after measurement.
- **Sprint 8 — System reliability:** negative paths, security, recovery, accessibility, mobile layout and second-domain end-to-end qualification.
- **Sprint 9 — Owner verification:** final signed-in owner run and explicit acceptance, last.

A sprint is complete only when its acceptance criteria and evidence exist. Sprint names are execution order, not delivery-date promises.

## 7. Definition of done for every work unit

Every implementation work unit must have:

- A user-visible objective and bounded scope.
- The exact existing module/contract it extends.
- Least-privilege tool and data access.
- Explicit failure, timeout, cancellation and stop behavior.
- Persisted task/run/checkpoint/evidence links where applicable.
- An independent verification requirement appropriate to risk.
- Automated regression tests, including failure cases.
- Exact-head GitHub Actions results and reviewable PR.
- Accurate documentation distinguishing implemented, tested, deployed, owner-verified and unverified.
- No paid dependency, secret, production change, worker or external side effect introduced without separate approval.

## 8. Hard boundaries

- Existing DarkFinMo repository and one website only.
- No separate Entity Core application or independent set of employee chatbots.
- Preserve Universal Agent Runtime, Model Centre, Business Capability Layer and the independent Node Agent OS, Browser Agent OS and Entity Core stores.
- Prefer free/open-source/local capabilities. No paid API, hosted model, hosting upgrade or paid fallback by default.
- No secret extraction, credential harvesting, quota evasion, paywall bypass or terms-of-service circumvention.
- No self-granted permissions, self-approval, unbounded agent creation or unrestricted shell/browser access.
- No production Render/Neon setting, secret, role, schema or data changes; no production migrations.
- **Standing user-authorized merge rule:** PRs may be merged directly to `main` without another prompt only after re-checking the exact PR head and current base, reviewing the complete diff, confirming no duplicate/conflicting changes, requiring all applicable exact-head GitHub Actions and external statuses to pass, satisfying applicable reviews/rulesets, confirming clean mergeability, and resolving all security, secrets, licensing, permission, architecture and acceptance blockers. If any gate is incomplete or uncertain, do not merge. After merge, separately verify the resulting `main` SHA, post-merge checks and the existing checks-pass Render auto-deployment. This does not authorize manual Render deployment or production settings, secrets, credentials, roles, schemas, data, migrations, paid services, workers or external side effects.
- No hosted workers, scheduled app jobs, Android background execution or external side effects until their independent security and commissioning gates pass.
- No real-money trading, broker execution or paper trading.
- No claim that synthetic qualification proves real inference, factual truth, investment skill or owner acceptance.

## 9. Current baseline and first executable task

**Verified baseline — 17 December 2026:** GitHub `main` is `521c7055da23252910ec33ff4244b5651c0c5d2d`. Its DarkFinMo CI, GitLab backup-mirror workflow and CircleCI status are successful. Production Render deployment `dep-dchdnorl550s73eeltjg` is live on the exact same commit. Nine PRs were open at this mainline baseline before the autonomous operating-model PR was opened. GitHub main branch protection is disabled. PR #710 is a documentation/governance proposal on branch `docs/autonomous-open-source-operating-model-20261217`; its latest exact-head DarkFinMo CI was queued and CircleCI was pending at the last check, so it is not yet accepted or merged. Re-query GitHub and Render at the beginning of every continuation; this paragraph is a timestamped checkpoint, not a substitute for live verification.

**First implementation task after this plan is recorded:** trace a plain Entity Core chat search request end-to-end, identify why its researched result is not rendered as the answer in the chat screen, then implement and test the smallest correct fix. Do not begin by adding more dashboard widgets or generic status panels. Continue with free-source reliability in the next dependency-ready workstream.

This plan supersedes older product-direction statements where they conflict with the requirements above, while preserving architecture and safety boundaries that remain compatible. It must be read at every continuation and updated through a reviewed PR when durable scope or acceptance evidence changes.


## 10. Autonomous open-source operating model — adopted direction 17 December 2026

The [Autonomous Open-Source Operating Model](ENTITY_CORE_AUTONOMOUS_OPEN_SOURCE_OPERATING_MODEL_2026-12-17.md) is an authoritative amendment. It supersedes conflicting references in this plan that make founder presence or founder-only approval a prerequisite for routine operations. It does not relax the prohibition on autonomous trading, secret access, permission self-escalation or unverified production changes.

Entity Core is to become a persistent, self-maintaining intelligence organization inside the existing DarkFinMo website. It must select and complete safe work from its roadmap without waiting for the founder to restate the objective or approve every routine action. The founder is the initial steward, not a single-person runtime dependency. Sensitive work is governed by independent reviewers and a designated maintainer/steward succession path.

The priority is a Codex-like Engineering Agent: repository inspection, objective planning, bounded file edits in an isolated workspace, regression tests, exact-head CI monitoring, evidence-backed draft PRs, bounded repair and restart recovery. The current GitHub reader is read-only and main branch protection is disabled, so implementation must proceed in stages; code execution and autonomous merge are not yet available in-product capabilities.

Adopt risk tiers: T0 observation/testing; T1 reversible feature-branch work and draft PRs; T2 security, identity, privacy, licensing, database and infrastructure changes requiring independent maintainer/steward approval; T3 high-impact transactions and destructive actions disabled or separately governed. Low-risk auto-merge is a later stage requiring branch protection, independent review, exact-head CI, rollback and canary evidence.

Kindness, equal dignity, non-discrimination, truthfulness, privacy and human well-being are foundational system principles. They must be evaluated and audited, not left as tone instructions. Prefer open-source, self-hostable and free-first components, with no mandatory paid provider or hidden spend. The repository currently has no inspected root licence file; open-source release requires an explicit compatible licence, contribution guidance and dependency/licence review before calling the project formally open source.

One verified increment per scheduled run is acceptable. Do not optimize for PR count. The daily ChatGPT development automation may continue safe work without founder presence, but it is not a continuously running product worker. Entity Core's own durable scheduler, queue, recovery, stop/pause controls, budgets and monitoring remain a separate product implementation and acceptance target.

## 13. Entity Core Adaptive Intelligence (ECAI) extension — adopted 17 December 2026

ECAI extends this plan; it is not a second runtime, app, repository or orchestration framework. It preserves the one DarkFinMo website, Entity Core command surface, six permanent employees, Universal Agent Runtime, Business Capability Layer, Model Centre, Dynamic Specialist Factory and separate Node Agent OS / Browser Agent OS / Entity Core stores and evidence boundaries.

### North star

Entity Core owns its persistent identity, objectives, authorized memory, task/control state, capability awareness, employee coordination and governed Evolution process. Foundation models are replaceable inference engines, not the identity or source of continuity. The same task/evidence contract must survive model switching, unload/reload, browser reload and interrupted execution.

### Subsystems and contracts

1. **Cognitive Kernel:** model-independent identity, objective and task controller. Persist identity and operational state outside provider prompts/conversation history. Keep memory authorization and runtime boundaries explicit.
2. **Self-Model / Device Capability Profiler:** expose a typed profile of supported runtime, registered capabilities, model availability, granted permissions, browser/OS features and approximate resource/network observations. Every value carries source, confidence and measurement time; unsupported or unavailable measurements remain explicitly unknown. No invasive fingerprinting.
3. **Adaptive Model Centre:** perform resource preflight before model download/load. Account for exact artifact/download size, weights, context/KV-cache estimate, runtime overhead, concurrent work and safety headroom. Check integrity and compatibility; require user consent for large downloads. Prefer deterministic computation for arithmetic and validation. On insufficient capacity, reduce context/concurrency or return a safe partial result; never invoke a paid fallback or silently download a model.
4. **Autonomous Coordination Protocol:** stable typed contracts for canonical identity, objective, model profile, registered skills/tools, private-memory boundary, permission ceiling, budget, deadline, supervisor, evidence requirements, independent reviewer and expiry. Commander remains accountable; Risk Auditor retains independent veto.
5. **Adaptive Memory:** separate working, episodic, semantic and operational records. Retrieve only authorized task-relevant data; retain provenance, confidence, timestamps and retention/deletion rules. Never merge the three runtime stores or treat generated model text as verified knowledge.
6. **Expressive Communication:** report actual progress, confidence, uncertainty, resource constraints, failures and recovery naturally. Empathetic language is a communication convention; do not assert subjective feelings, sentience or consciousness as fact.
7. **Governed Evolution:** analyze verified outcomes and approved benchmarks; propose evidence-linked changes with expected impact, risks, cost, test plan and rollback. Experiments run in isolation and compare against baselines. Evolution cannot approve itself, grant permissions, alter policy, modify production or change model weights.

### Device adaptation and graceful degradation

Qualify supported environments by measured capabilities rather than marketing names. Test very-low-end, low-end mobile, mid-range mobile/laptop, high-end PC and dedicated-host profiles using actual supported observations. Unknown measurements remain unknown. Monitor resource pressure during execution; reduce concurrency/context, checkpoint, switch only to an already approved compatible profile, or stop with an honest limitation. Do not claim universal compatibility with arbitrary devices.

### ECAI implementation sequence and evidence

| Work unit | Dependency / implementation | Minimum acceptance evidence |
|---|---|---|
| ECAI-0 — specialist lifecycle | Existing Dynamic Specialist Factory and runtime bridge | Browser-level cancellation, expiry, account-switch fencing, Risk veto, interruption/recovery, idempotent retirement and purge. Unit fixtures alone do not close this gate. |
| ECAI-1 — device profiler | Existing typed device capability profile | Unknown/inaccurate API, unavailable GPU, low memory/storage, browser restrictions and resource-exhaustion tests; synthetic evidence separated from real-device evidence. |
| ECAI-2 — adaptive model preflight | Existing Model Centre plus ECAI-1 profile | Exact artifact identity/size, memory and KV-cache estimates, headroom, consent for large downloads, compatibility, load/unload failure, network loss, quota boundary and no-paid-fallback tests. |
| ECAI-3 — Cognitive Kernel | Existing Entity Core task and persistence contracts | Identity/task/memory continuity across model switch, unload/reload, browser reload and interruption without merging runtime stores. |
| ECAI-4 — coordination protocol | Existing Universal Agent Runtime identity/permission/evidence contracts | Six canonical employees and reviewed temporary specialists have distinct model profiles, permissions, budgets, deadlines, supervisors and reviewers. |
| ECAI-5 — expressive communication | Existing chat result contract | Tests for uncertainty, failure, resource degradation and recovery; no unsupported emotional/consciousness claims. |
| ECAI-6 — memory and Evolution | Provenance and evidence contracts | Retention/provenance tests, isolated experiments, independent review and measurable before/after outcomes. |
| ECAI-7 — environment qualification | ECAI-1 through ECAI-6 | Reproducible supported low-end/mobile/PC runtime evidence and graceful degradation; unsupported adapters remain unqualified. |

### Evidence classification

Every ECAI claim must be labelled separately as planned, implemented, unit-tested, synthetic-accepted, public-source-tested, real-device-tested, owner-verified or deployed. A mocked device is not a real device; a passing browser test is not proof of the owner's hardware; deployed code is not proof that a model has loaded locally. Record exact model/artifact identity and attestation evidence where applicable.

### Cross-cutting priority and governance

ECAI work must not displace an unfinished P0 chat-result defect, an active non-duplicative PR addressing that defect, or the earliest dependency-ready work unit. Parallel streams are allowed only with agreed contracts and isolated file ownership. T0/T1 work proceeds under the autonomous operating model; T2 changes require independent review and the designated maintainer/steward approval path. Product-native workers remain disabled until identity, least privilege, authentication, budgets, stop/kill, monitoring, recovery and free-tier acceptance are independently verified and commissioning is approved. P9 owner-session acceptance remains the final product acceptance gate, not a prerequisite for routine T0/T1 engineering.
