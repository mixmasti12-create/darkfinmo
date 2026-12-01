# DarkFinMo Independent Agent Runtime — Historical Phase 3 design

Status: the original companion-based Phase 3 design is superseded by the browser-native Agent Runtime described in [Browser Agent Runtime — Phase 4](./browser-agent-runtime-phase4.md) and [Browser Agent OS Phases 5–8](./browser-agent-os-phases5-8.md).

The active implementation is not a local SQLite/Ollama service. It runs from Mission Control in the open browser page, calls the injected shared Browser Model Kernel, uses IndexedDB task and execution ledgers, and exposes one explicit manual task run per specialist click. Its four role-bound tools are local bounded operations; Data Scout reads supplied excerpts only.

The historical companion API routes and installation instructions below are not required to run the current browser application. Do not follow them to activate the current Agent OS. No Termux, local daemon, bearer token, remote inference service, automatic worker, broker or production deployment is part of the current browser runtime.
