# Entity Core S3 Sandbox and S2 Durable Scheduler Evidence — 22 December 2026

## Source baseline and deployment boundary

- Repository: `mixmasti12-create/darkfinmo`.
- GitHub main at verification: `9e9e8789af363b8f84d09b51266d8743fc7821e3`.
- Render service: `darkfinmo-production`, ID `srv-dc4l60e1egvs738s0r2g`, configured to deploy GitHub `main`.
- Live deployment: `dep-dcknvjnb9u1s73fa8i7g`, exact SHA `9e9e8789af363b8f84d09b51266d8743fc7821e3`, status `live`.
- PR #780 and PR #769 are feature branches; neither is in production. Render production configuration and environment were not changed.
- Render app-error/fatal and HTTP 5xx log queries returned no entries in the queried recent log window (approximately 14–21 December 2026). This is log evidence only, not a substitute for functional browser or production-host qualification.

## S3 PR #780 — current exact head and state

- PR: https://github.com/mixmasti12-create/darkfinmo/pull/780
- Exact tested head: `1bb04f304cd4e00f6be8331df5c8898e9d6ddfb3`.
- Base: `9e9e8789af363b8f84d09b51266d8743fc7821e3`; zero commits behind at verification.
- PR state: open, draft, mergeable. No submitted reviews, inline review comments or requested reviewers were recorded.
- **Do not self-approve, merge or commission this PR.** It is an isolated OS execution primitive only.

### Per-task cgroup v2 resource enforcement

For each capability invocation, the executor creates a unique cgroup beneath a pre-delegated cgroup v2 subtree. It fails closed unless `cpu`, `memory` and `pids` controllers are available and enabled. The process launcher is kept behind a pre-exec gate until its PID is moved into the task cgroup and membership is verified. The executor writes and reads back:

- `memory.max`: default 256 MiB.
- `memory.swap.max`: zero.
- `pids.max`: default 32 processes/threads.
- `cpu.max`: default 100% quota.

Timeout, cancellation, output overflow and OOM paths use cgroup-level hard termination. Cleanup requires the cgroup to report `populated 0` before removal. Failure to create, verify, empty or remove the group fails closed. The injected evidence writer receives the enforced resource limits and measured usage.

### Resource enforcement tests

The dedicated Linux qualification has **17 tests passed, zero failures and zero skips** in both events:

- Push qualification: https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896387485
- PR qualification: https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395038

The suite includes:
- real Bubblewrap namespaces and host secret/network denial;
- 128 MiB task memory-pressure/OOM fault injection, proving the task is killed before evidence commit;
- PID exhaustion under a task `pids.max=8`, where further Node worker-thread creation is rejected by the kernel;
- sustained CPU work under a 10% quota, measuring process CPU time against wall time to prove throttling rather than merely checking the `cpu.max` file;
- hard cancellation, absolute deadline termination, output limits and cgroup cleanup.

### Seccomp hardening

Bubblewrap receives a compiled, architecture-checked cBPF filter through inherited file descriptor 3. The policy declares x86-64 and AArch64 syscall-number maps, validates the audit architecture, and rejects unsupported ABIs. It denies fork/vfork, clone3, non-thread clone and namespace-capable clone flags, `unshare`, `ptrace`, mount/namespace administration, process-memory access, BPF, module loading, keyrings, perf, userfaultfd, io_uring and related host-sensitive interfaces.

A native integration probe verifies that fork and namespace unshare return `EPERM`, ptrace is denied, and ordinary stdout remains available. This is a syscall **denylist hardening layer**, not a complete syscall allowlist, formal proof of kernel isolation or substitute for a VM boundary.

### Bounded text artifact handoff and integrity receipts

A capability may return a bounded `artifacts` array. Supported outputs are UTF-8 plain text, Markdown, CSV and JSON; binary formats and path-based exports are rejected.

Limits:
- at most 10 artifacts;
- at most 128 KiB per artifact;
- at most 512 KiB aggregate;
- safe basename only, no path traversal or duplicate names.

The normalizer rejects unsupported MIME/extension combinations, invalid Unicode/control characters, malformed JSON and unapproved extra metadata. It normalizes CRLF/CR to LF, redacts secrets, canonicalizes/redacts JSON, computes a SHA-256 digest for each exact normalized UTF-8 artifact, and binds the complete artifact list into the aggregate deliverable digest.

The injected writer must return an ordered structured receipt per artifact containing `name`, `ref`, `bytes` and `sha256`. The sandbox rejects missing or duplicate refs and any mismatch in name, length or digest. The type contract requires the writer to independently re-hash the exact UTF-8 bytes and atomically bind artifact references to the aggregate digest.

**Storage boundary:** this is an artifact handoff/receipt contract. No production artifact storage backend, transactional database writer or scheduler runtime integration is wired by PR #780.

### Full exact-head checks

All exact-head checks passed on `1bb04f304cd4e00f6be8331df5c8898e9d6ddfb3`:

| Check | Run | Result |
|---|---|---|
| S3 Linux qualification — push | [50896387485](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896387485) | 17 passed, 0 failed, 0 skipped |
| S3 Linux qualification — PR | [50896395038](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395038) | 17 passed, 0 failed, 0 skipped |
| DarkFinMo CI — push | [50896387680](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896387680) | passed |
| DarkFinMo CI — PR | [50896395143](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395143) | passed |
| Browser/workspace and account-isolation smoke | [50896395085](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896395085) | passed |
| Android Companion | [50896394899](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50896394899) | passed |
| CircleCI `ci/circleci: verify` | combined status on exact head | passed |

The PR-side DarkFinMo CI reports 2,221 tests total: 2,208 passed, zero failed and 13 skipped. These 13 skips are from the ordinary test container; the dedicated Linux OS qualification ran all 17 sandbox tests with no skips. CI also completed typecheck, production build, built-server smoke, full browser regression and isolated Agent OS Function bundle publication/import/unauthenticated-trigger rejection.

## S2 — read-only production Neon database audit

Production Neon project `darkfinmo-production` (project ID `summer-thunder-19070390`), default/main branch `br-withered-dust-big1cizz`, was inspected using read-only catalog queries on 22 December 2026. No SQL writes or migrations were applied.

Observed separate existing persistence boundaries:

- Agent OS queue and consent/quota: `agent_os_job_queue`, `agent_os_job_events`, `agent_os_job_execution_consent_events`, `agent_os_job_quota_account_state`, `agent_os_job_quota_daily_usage`, `agent_os_worker_slots`, and `agent_os_cloud_snapshots`.
- Entity Core canonical task ledger: `entity_core_tasks`, `entity_core_task_events`, `entity_core_task_checkpoints`, `entity_core_task_execution_claims`.

The task ledger has owner/task identity, plan/status/version, sequenced events/checkpoints and complexity. Execution claims hold claimant, generation and lease expiry. The inspected production schema did not expose scheduler-specific recurrence/control tables, scheduler-specific deadlines/resource budgets/control epochs, or any public SQL routines with names matching `%scheduler%` (zero matching functions).

The JS durable adapter remains a contract/interface only. Its required callback transaction cannot honestly be implemented by chaining separate browser RPC calls and asserting they share one PostgreSQL serializable transaction. The design must choose either:
1. a verified server-side PostgreSQL transaction boundary for the adapter callback; or
2. a redesigned high-level operation contract where each operation maps to a single stored procedure that atomically performs all required writes.

Do not merge the Agent OS queue, Browser Agent OS persistence and Entity Core canonical task/evidence stores by assumption. Any future schema/adapter work must be built and conformance-tested on an isolated Neon validation branch first. Production main remains unchanged.

The source-backed findings were recorded on issue [#556](https://github.com/mixmasti12-create/darkfinmo/issues/556). This audit does not claim the database adapter is implemented.

## Other current scheduler/runtime work

- **PR #769 — S4 recovery/observability:** exact head `39bcc0403462fed1f06630b9cfdce47e5dd2cd10`, zero commits behind current main. Push/PR DarkFinMo CI, browser smoke, Android Companion and CircleCI passed. No independent reviewer or review submission exists. It is a read-only recovery assessment; no telemetry persistence or recovery execution is enabled.
- **Issue #555 — runtime-specific persistence:** current-main-derived Node Agent OS SQLite hard-kill qualification passed in [workflow 50887101405](https://github.com/mixmasti12-create/darkfinmo/actions/runs/50887101405). A separate Node Data Scout process was SIGKILLed during a subsequent model step; a fresh runtime reopened the same SQLite database and resumed from the completed search checkpoint without duplicate search/evidence/tool records. The fixture used deterministic search/model adapters, not live external data. Browser Agent OS IndexedDB and Entity Core profile IndexedDB/account-bound Neon ledger remain distinct. Further kill-boundary, quota/full-device, schema-tamper, duplicate-import and separate-device owner-restore acceptance remains open.
- **Issue #558 — model artifact integrity:** custom manifest/shard checks exist, but trusted runtime-integrated per-shard verification and benchmark qualification remain open.

## Remaining S3/S2/S4/S5/S6 gates

1. Independent security review of PR #780; no self-approval and no merge until review is complete.
2. Production-host qualification for cgroup delegation, Bubblewrap and seccomp; the GitHub-hosted Ubuntu 24.04 qualification does not prove Render-host compatibility.
3. Durable artifact storage and a real atomic evidence writer are not wired.
4. S2 durable scheduler adapter design/conformance and any future isolated migration rehearsal remain open.
5. S4 recovery/observability must be integrated with the durable adapter and independently reviewed.
6. S5 independent security/governance review remains mandatory.
7. S6 remains a separate owner commissioning decision.

No production scheduler worker, queue poller, recurring timer, durable recovery executor or autonomous background task was enabled by this work.
