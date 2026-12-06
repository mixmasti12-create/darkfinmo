# DarkFinMo Agent OS — Phase 1 Foundation

Status: browser-native foundation implemented on the isolated feature branch. The former SQLite/loopback companion specification in this file is historical and is not the active runtime.

## Six registered identities

- Commander — mission planning, delegation, review and staging decisions.
- Data Scout — source review and provenance.
- Quant Strategist — deterministic finance calculations and scenarios.
- Risk Auditor — independent artifact verification and critical veto authority.
- UX Intelligence — first-party user-supplied UX observation review.
- Evolution Agent — reviews completed mission evidence and proposes bounded process improvements; it does not claim ordinary specialist tasks, invoke tools or change permissions.

Each identity has versioned role instructions, a permissions allowlist, a private workspace and separate memory namespace. Evolution uses a governed review-only loop; the other five identities retain their defined planning and specialist responsibilities. The Agent OS database is separate from Entity Core's database.

## Browser persistence and task foundation

Mission Control uses a browser Worker and IndexedDB database `darkfinmo-agent-os-browser` for agents, missions, tasks, messages, memories, evidence, calculations, artifacts, run history, checkpoints, trace events and workspace records. The browser client sends typed requests to its Worker; it does not expose a companion API, bearer token, local TCP port or SQLite file.

The role registry is seeded into IndexedDB while preserving user-selected agent status and existing timestamps. Task claims use bounded leases and selected-mission scoping. Private memory requests must name one registered agent; a specialist cannot read another specialist's private records.

## Execution boundary

This phase provides registered identities and durable browser-local records. Specialist reasoning is covered by the later browser Agent Runtime phase. A queued task is not a completed run. Background scheduling, shell access, broker connections, secret management and production deployment are not enabled.

## Active architecture

Entity Core and Agent OS remain separate systems. They share one page-level Browser Model Kernel, which serializes model inference. Only deliberate messages and user-published knowledge pass through the separate coordination bridge.
