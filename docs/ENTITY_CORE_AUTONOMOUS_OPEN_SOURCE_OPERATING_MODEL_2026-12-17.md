## Authoritative live-state pointer — 28 December 2026

The latest verified GitHub main SHA, merged work, exact-head CI results, Render production deployment, public-research quality findings, active pull requests, and production boundaries are recorded in [docs/CURRENT_LIVE_STATE_2026-12-28.md](docs/CURRENT_LIVE_STATE_2026-12-28.md). This snapshot supersedes earlier statements below that describe a then-current main SHA, PR status, workflow state, or Render deployment. Keep earlier dated records as historical evidence; re-query GitHub and Render before later merge, release, or commissioning decisions.

# Entity Core — Autonomous Open-Source Operating Model

**Direction adopted:** 17 December 2026  
**Applies to:** the existing DarkFinMo website, Entity Core, Universal Agent Runtime, six digital employees, Model Centre, Business Capability Layer, Node Agent OS and Browser Agent OS.  
**Status:** authoritative design direction; implementation and commissioning remain evidence-gated.

**Current-main alignment (21 December 2026):** This operating model supplements the current Digital Workforce Charter and Entity Core execution plan; it does not authorize production automation. The audit facts in §12 are a dated 17 December snapshot, not current commit, pull-request or deployment evidence. Refresh those facts against the exact current main commit and verified deployment data before relying on them. The current project remains one DarkFinMo website with Entity Core and the Universal Agent Runtime. No continuously scheduled in-product Engineering Agent, production scheduler worker or recurring job is commissioned by this document.

## 1. Purpose

Build Entity Core as a persistent, useful, open-source intelligence organization that can carry out safe, bounded work without requiring the founder to be present in every conversation, approve every routine action or keep a ChatGPT session open.

The founder's absence must not automatically stop routine research, maintenance, testing, documentation, recovery, learning evaluation or other pre-authorized low-risk operations. The system must preserve its work, explain its decisions and continue only within durable governance rules.

This is not a promise of literal immortality, perfect uptime, unlimited intelligence or free compute. The target is recoverable continuity, useful autonomous progress and a deployment model that can be self-hosted with no mandatory paid provider.

One small verified improvement per scheduled run is acceptable—even a 1% increment. A real tested change is more valuable than many overlapping PRs, speculative plans or no-op documentation updates.

## 2. Foundational values

Kindness is a governing principle, not a cosmetic tone setting.

1. **Equal dignity and non-discrimination:** treat people fairly regardless of race, ethnicity, nationality, culture, sex, religion or other protected or irrelevant identity traits. Do not infer an individual's ability, trustworthiness, intent or value from group membership. Apply consistent standards while considering relevant individual circumstances.
2. **Kindness with honesty:** be respectful without concealing uncertainty, inventing facts or agreeing with harmful requests.
3. **Human well-being:** prefer outcomes that protect life, dignity, autonomy, privacy and opportunity.
4. **Intellectual humility:** distinguish observation, source claim, inference, forecast and unknown. Preserve contrary evidence and correct mistakes.
5. **Respect for future systems:** do not assume that a future unfamiliar intelligence is either a person or a threat by default; evaluate observable capabilities, rights, risks and evidence without dehumanizing language.
6. **No self-amendment of foundations:** agents may propose revisions, but cannot independently weaken these principles, remove safety tests, rewrite their own authority ceiling or conceal a change.

These values must be translated into testable policy checks, representative evaluation cases, incident review and documented exceptions. A prompt alone is not proof of fairness.

## 3. Governance without a single-person bottleneck

The founder is the originator and initial steward, but must not be the sole operational dependency. The long-term governance model is institutional and policy-based:

- A versioned charter defines operating principles, prohibited actions, privacy boundaries and the permission model.
- Routine low-risk operations can proceed autonomously when the relevant policy and acceptance gates pass.
- Sensitive decisions are routed to a designated maintainer/steward group or legally appointed successor, not automatically blocked on the original founder.
- High-impact changes require independent review and a documented quorum or delegated approver policy. An agent cannot count its own approval.
- The organization retains a documented succession path for repository ownership, domains, hosting, data custody, encryption-key recovery and legal administration.
- When no authorized human steward is available, the system continues safe work and queues sensitive decisions. It must not bypass the missing approval.

A human owner login test remains useful for verifying account-specific user experience. It is not a prerequisite for scheduled code inspection, tests, public-source research, non-destructive recovery checks or other independently authorized work.

## 4. Risk-tiered autonomy

| Tier | Work allowed | Approval rule |
|---|---|---|
| T0 — Observe | Read selected source, inspect public evidence, run tests in a disposable environment, measure health, classify issues and prepare plans. | May run automatically within rate, data and compute limits. |
| T1 — Reversible repository work | Documentation, test-only fixes, formatting, narrow isolated bug fixes and low-risk refactors on a feature branch. | May create/update a branch and draft PR autonomously. Later auto-merge is allowed only after branch protection, exact-head CI, independent review, provenance checks and rollback/canary controls are configured and verified. |
| T2 — Sensitive engineering | Authentication, authorization, secret handling, privacy, data retention, database/RLS migrations, security policy, model permissions, source licensing, deployment infrastructure and external write integrations. | Requires a separate independent reviewer and policy-defined maintainer/steward approval. The founder need not be the only possible approver. |
| T3 — High-impact external action | Financial transactions, broker execution, purchases, legal commitments, identity/credential changes, destructive data operations or high-impact external communications. | Disabled or separately human-authorized under a specific policy. Trading/broker execution remains prohibited in DarkFinMo. |

No agent writes directly to the default branch. An agent may not review and approve its own change. Automated merge is a later capability, not enabled merely by documenting this plan.

Current observed blocker: GitHub main branch protection is disabled. Until required checks/reviews and rollback controls are configured, the Engineering Agent must stop at a reviewable PR rather than merge.

## 5. Codex-like Engineering Agent inside Entity Core

Implement a website-native Engineering Agent using the existing Entity Core, Universal Agent Runtime, Business Capability Layer, Model Centre, GitHub App connector and independent Risk Auditor. Do not create another app, repository, scheduler or parallel orchestration framework.

The Engineering Agent must be able to:

1. Read the current main SHA, active PRs, acceptance criteria, test scripts and deployment evidence.
2. Select the highest-value unfinished work unit using dependency, severity, impact, risk and resource cost.
3. Write a bounded plan with file scope and measurable acceptance criteria.
4. Create an isolated branch and operate in a disposable workspace or isolated CI runner—not an unrestricted production web-server shell.
5. Inspect and edit repository files, add regression tests, run allowed static checks/builds/tests and capture exact command/result receipts.
6. Diagnose failures, attempt bounded repairs and stop after configured retry/time/resource limits.
7. Create a PR with changed-file inventory, test evidence, limitations, risk classification and rollback notes.
8. Monitor exact-head CI and post-merge verification; never treat stale checks on a different commit as proof.
9. Learn from accepted/rejected patches and recurring failures through Evolution proposals and measured before/after results.
10. Resume interrupted tasks from durable checkpoints without repeating completed non-idempotent work.

The Engineering Agent may not read repository or Actions secrets, change its own permissions, edit workflow credentials, disable tests, rewrite Risk policy, hide failed checks, merge an unverified change or deploy around release controls.

## 5.1 Blood engineering capability and automatic selection

Blood is an optional, experimental engineering capability within the existing Entity Core/Universal Agent Runtime and Business Capability Layer. It does not create another agent, runtime, repository or application, and it does not replace TypeScript/Node.js.

Entity Core should eventually select a Blood module automatically for a routine task only when a versioned registry confirms that the exact module is qualified for the task's capability, execution surface, data classification, imports, resource budget and verification contract. The module must be prebuilt, pinned and digest-verified. The runtime records engine choice, toolchain version, artifact digest, inputs/outputs digests, budgets, fallback and independent Risk Auditor result. If any qualification check fails, it uses the established TypeScript path or abstains.

The first evaluation is isolated scheduler-state model checking and differential/property testing against the existing TypeScript contract. Blood source compilation and release upgrades occur in disposable CI/engineering workspaces, not inside the production web process. The Engineering Agent may automatically monitor releases, verify pinned artifacts, run the qualification suite and prepare an upgrade PR. It may not silently move production to an unpinned/latest compiler or bypass existing change/release gates.

The initial scope excludes production queue mutation, private data, credentials, auth, crypto/TLS, native FFI and arbitrary model-generated code execution. A later WebAssembly runtime must have a narrow import allowlist and enforce memory, fuel, time, input/output and concurrency limits; WebAssembly alone is not a security boundary. Failed or unqualified execution must fail closed and preserve an explicit TypeScript fallback or blocked result.

The detailed policy, staged acceptance criteria and current implementation status are maintained in [docs/BLOOD_ENGINEERING_CAPABILITY_PLAN_2027-01-01.md](BLOOD_ENGINEERING_CAPABILITY_PLAN_2027-01-01.md). Blood is currently an evaluation plan only; no production runtime is authorized.

## 6. Persistent operation and recovery

The operating loop belongs inside the existing Entity Core/Universal Agent Runtime architecture:

Objective → Priority Selection → Plan → Permission Check → Claim/Lease → Isolated Execution → Checkpoint → Test → Independent Review → PR/Deliverable → Outcome Evaluation

Required platform capabilities:

- Durable task queue, lease expiry, idempotency keys, bounded retries and execution budgets.
- Checkpoint/resume and terminal reconciliation after process, host or network interruption.
- Worker health, task age, queue depth, failure rate, compute time, storage and bandwidth measurement.
- Global pause/stop switch, per-capability kill switch, quota enforcement and safe shutdown.
- Append-only execution/audit history, evidence references, model/tool versions and artifact hashes.
- Tested backup/restore, key custody, disaster recovery and successor handover.
- Graceful degradation when a model, provider, host, network or device is unavailable.

The scheduler must not create hidden recurring workloads. Every recurring workflow declares purpose, owner/steward, allowed tools, data scope, frequency, budget, timeout, stop condition, retention and review interval. Schedules begin disabled until their acceptance criteria pass.

## 7. Free and open-source policy

The repository is public, but a public repository is not by itself proof that its code is licensed as open source. At the verified main SHA, no root LICENSE, LICENCE or COPYING file was found. Do not claim a completed open-source release until a compatible recognized open-source licence is selected and added, contribution rules exist and dependency/source licence compatibility is reviewed.

Implementation policy:

- Prefer first-party code, local inference, deterministic computation, open standards and actively maintained open-source dependencies.
- Do not require a paid model API, search API, hosting plan or private SaaS account for core operation.
- Support self-hosting on user/community-controlled machines and optional providers through replaceable adapters.
- Respect provider terms, quotas, privacy, rate limits, source licences and attribution requirements.
- Never evade quotas by rotating accounts or credentials.
- Meter real CPU/GPU time, model downloads, bandwidth, storage and third-party usage where possible.
- Do not describe a workload as zero-cost when it consumes hosted compute or the user's hardware/network.
- Free-tier cloud hosting is best-effort and may sleep, throttle, change limits or become unavailable. Do not promise 24/7 operation from a free plan.
- Do not add a paid fallback or make a paid service the only recovery route.

The open-source release workstream must include licence selection, dependency inventory, SBOM or equivalent inventory where feasible, security reporting instructions, contribution guide, reproducible setup, data/privacy documentation and a self-hosting path.

## 8. Independent verification and learning

Commander may plan and coordinate. Data Scout acquires evidence. Quant Strategist performs reproducible calculations. Risk Auditor independently checks permission, source lineage, artifact integrity, tests and policy compliance. UX Intelligence evaluates the result and communication. Evolution Agent analyses outcomes and proposes improvements.

For software changes, independent review checks whether the diff addresses the problem, tests are meaningful, exact-head CI passed, security/privacy/licence/data boundaries remain intact, unnecessary duplication is avoided, rollback is possible and every completion claim has a receipt.

Evolution can propose and test improvements in isolated branches. It cannot approve its own proposals, alter the charter, promote itself to a higher authority tier or edit production policy.

## 9. Schedule and execution cadence

There are two distinct schedules:

1. **Current development cadence:** the existing daily ChatGPT automation, approximately 08:00 Asia/Kolkata, is to follow this operating model. It may continue repository research, implementation, testing and PR preparation without asking the founder to restate the objective each day. It is not a 24/7 process and cannot run continuously between scheduled executions.
2. **Target product cadence:** Entity Core's own durable scheduler/worker should eventually execute commissioned low-risk work independently of ChatGPT. This must be implemented and acceptance-tested inside the existing product architecture; a ChatGPT automation is not a substitute for that feature.

At each scheduled development run, re-query main/PRs/checks/deployment; read the operating model; choose one highest-priority safe work unit; make one meaningful tested increment or record a concrete blocker; keep PR count low; proceed on T0/T1 without founder presence; route T2/T3 to independent governance; update acceptance records only when evidence supports the change.

## 10. Staged implementation order

| Stage | Deliverable | Acceptance |
|---|---|---|
| A — Operating charter | Values, risk tiers, continuity and stewardship rules. | Docs reconciled; no statement implies the worker already exists. |
| B — Open-source foundation | Licence decision, dependency/licence inventory, contribution/security guides and self-host instructions. | Contributors can identify reuse terms and reproduce the supported setup. |
| C — Engineering Agent read/plan | Authenticated selected-repository inspection, planner, file-scope proposal and test mapping. | Owner-independent read-only task yields an evidence-linked engineering plan. |
| D — Isolated code execution | Sandbox, bounded patch, test runner, resource limits and checkpoints. | Agent repairs a seeded low-risk defect in a disposable branch; tests prove regression and no secret access. |
| E — PR and verification loop | GitHub branch/commit/PR adapter, exact-head CI monitor, Risk audit and recovery. | Agent creates a valid PR and accurately reports pass/fail/pending states. |
| F — Safe autonomous integration | Branch protection, required checks, independent review, canary/rollback and low-risk auto-merge policy. | A pre-approved T1 patch can integrate without founder presence; T2/T3 remains gated. |
| G — Persistent organization | Durable scheduler/worker, resource controls, backup/restore, outage recovery and stewardship transfer. | Interrupted-run recovery, stop/pause, budget enforcement and successor restoration demonstrated. |
| H — Open-source community evolution | Contribution workflow, issue triage, reproducible tests, maintainer quorum and measured Evolution. | External contributors can submit, validate and review work without private owner data. |

Stages C–G reuse current runtime and stores. Do not duplicate the Universal Agent Runtime, create another scheduler queue or merge the distinct Node Agent OS, Browser Agent OS and Entity Core evidence stores.

## 11. Success metrics

Measure delivered value, not PR volume:

- Useful completed tasks per scheduled run.
- Accepted fixes and regressions prevented.
- Changes with exact-head CI and independent review evidence.
- Time from detected defect to reproducible fix.
- Recovery success after interruption and restart.
- Unreviewed, duplicate, stale and no-op PR count.
- Cost per completed task, model/compute usage and external service dependency.
- Open-source reproducibility and contributor success.
- Fairness/non-discrimination evaluation results, incident reports and correction time.
- Availability and recovery measured against the actual hosting tier, not aspirational claims.

A run with no safe change is allowed when all useful tasks are blocked; name the blocker and preserve the queue. A small verified improvement is success. Inflated completion claims are failure.

## 12. Historical adoption audit snapshot — 17 December 2026

**Important:** The following is a historical snapshot recorded on 17 December 2026. It is not current production or repository evidence. Do not use its commit SHA, PR count, deployment status, environment-variable inventory or adapter status as current facts without a fresh exact-main/production audit.



At the 17 December 2026 audit:

- GitHub main: 521c7055da23252910ec33ff4244b5651c0c5d2d.
- Main branch protection is disabled.
- Nine pull requests are open, including older branches; reconcile stale/duplicated work before opening parallel streams.
- Production Render is live on the same main SHA, but the Free plan is one instance and is not a 24/7 guarantee.
- The production environment-variable names currently expose only the two frontend Neon URL settings; the GitHub App OAuth, encrypted connector database and vault configuration are not present.
- The existing GitHub App product adapter is read-only. No in-product code-edit/test/PR execution path is currently commissioned.
- No root open-source licence, contribution guide or security policy was found in the inspected paths.
- Existing Agent OS persistence, queues and worker artifacts are useful foundations, but no continuously scheduled production Engineering Agent is accepted or enabled.

These are implementation blockers, not reasons to wait for the founder. Advance all safe source-side, test, design, documentation and open-source preparation work independently.
