> **Current source of truth (27 December 2026):** [Current live state](CURRENT_LIVE_STATE_2026-12-27.md) supersedes older main, Render, PR-head and dependency status below where they conflict. Historical entries remain retained.

> **Architecture update — 22 December 2026 (later backend-first direction):** This document records the existing browser/phone-local provider implementation. The future target is a centrally managed **backend Model Centre** using a private, resource-qualified local/open model runtime (initial adapters: Ollama and llama.cpp), with an approved model registry, artifact integrity, explicit load/unload, bounded inference queues, cancellation, health/resource management and exact invocation attestation. This implementation is deliberately deferred until the entire pre-existing roadmap P0–P10 is complete and accepted; it is not the current engineering priority. See [DarkFinMo Master Execution Plan](./DARKFINMO_MASTER_EXECUTION_PLAN_2026-12-22.md).
>
> Render's existing Free web service remains the website/control plane and must not host large model weights or substantial inference. The existing Node Agent OS integration is loopback-only and is a starting point; do not weaken that restriction or expose a public model endpoint to make remote connectivity work. A private authenticated service boundary and independently qualified model host are required before website cutover.
>
> Browser WebLLM remains an explicit optional transition/edge provider until backend parity and real-host acceptance pass. The Android/Termux provider remains optional and foreground-only; it is not a prerequisite for the website. No provider may silently fall back to cloud or paid inference. Do not remove the current browser path until a replacement is fully accepted.

---

# DarkFinMo Model Centre — browser and phone-local providers

Status: PR #173 adds an optional, explicit Termux/llama.cpp provider to the Android companion. Browser WebLLM remains the default provider. The Termux bridge is source-reviewed and covered by automated Android/Model Centre tests; physical-device installation and inference remain release gates.

## Provider architecture

Entity Core uses one page-level Model Centre contract with provider adapters. Current providers are:

- **Browser WebLLM** — browser-local inference through the shared Web Worker. The user must explicitly load a supported model; model files remain in the browser-managed cache.
- **Termux Agent OS** — optional phone-local inference through the Android native bridge. Termux runs llama.cpp on loopback and exposes a local Agent OS Model Centre. The user must explicitly pair the 64-character bearer token, inspect installed models, assign a model to a registered agent, and select Termux as the active provider.

The default provider is Browser WebLLM. Selecting Termux is an explicit choice. Requests never silently fall back between providers or to a hosted API. Provider identity, runtime location, model name and invocation provenance are preserved in Model Centre results.

## Termux/Android boundary

The native Android bridge talks only to `http://127.0.0.1:4317`. It allows model status, live model inventory inspection, assignment listing, an explicit per-agent model assignment, and structured model inference. The native bearer token is account-bound and stored in Android Keystore; it is not exposed to JavaScript, browser storage, application logs or remote services.

Android network security keeps cleartext traffic disabled except for the exact loopback IP. The Termux Agent OS binds to loopback only and its CORS origin list is limited to the isolated DarkFinMo candidate website. No public listener, LAN listener, arbitrary shell bridge or remote model endpoint is introduced.

The companion now exposes six persisted finance-only Agent OS identities: Commander, Data Scout, Quant Strategist, Risk Auditor, the stable legacy UX/News Intelligence identity, and Evolution Agent. Evolution has a dedicated meta-review loop and requires its own installed-model assignment for post-mission learning; it does not receive ordinary task-execution tools or queue privileges. A model must be installed and explicitly assigned before an identity can use the Termux provider. Commander must have an available assignment before Termux can become the main Entity Core chat provider.

## Assignments and commissioning

Assignments are per registered identity, even though the local inference runtime may be shared. The native UI displays installed local models and assignment readiness. Model assignment is a permission-checked Agent OS operation recorded in the local Agent OS trace. An assignment is only selectable when the local runtime reports the model as installed.

A passing commissioning benchmark demonstrates only that the tested workflow behaved as recorded. It does not establish financial reasoning quality, factual accuracy, forecast calibration or profitability.

## Operational instructions

Run `scripts/termux-install.sh`, download a compatible GGUF model with `scripts/termux-download-small-model.sh`, then start `scripts/termux-phone-start.sh` in Termux. Keep that session active while using the Android companion on the same phone. Copy the local bearer token printed in the Termux session into the explicit pairing field in the APK. Do not share screenshots or logs containing this token.

The Termux runtime is foreground-only. Android background workers, WorkManager scheduling, a foreground service and unattended task execution remain disabled. The local provider is not a substitute for the shared persistent production Core; it is a user-controlled inference companion.

## Explicit non-goals

No hosted inference API, paid model, automatic model download, remote provider fallback, arbitrary shell access, broad phone-file access, production deployment, broker order or real-money trading is enabled by this bridge.
