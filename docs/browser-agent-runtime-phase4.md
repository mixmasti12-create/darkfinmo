# Browser Agent Runtime — Phase 4

Status: implementation candidate on the isolated feature branch. This phase enables manually triggered specialist runs inside the browser. It does not enable automatic background scheduling, production release, live trading, or external AI APIs.

## Two separate systems, one shared model kernel

Entity Core and the five-agent Agent OS remain different application systems:

- Entity Core keeps its own objective loop, IndexedDB database, state, memory and execution history.
- Agent OS keeps its own five identities, missions, task queues, evidence/calculation ledger, run ledger, checkpoints, private memories, skills, workspaces, tool permissions and veto records.
- Both workspaces call the same page-level Browser Model Kernel instance. The Agent OS execution runtime receives that kernel as an injected interface; it does not create another WebLLM engine or another model download.
- The Browser Model Kernel serializes inference. Separate agents can run their local tool/storage work independently, while model decoding is queued one request at a time to protect the phone's GPU and memory.
- The two systems communicate only through the separately persisted coordination bridge when a user explicitly sends a message or publishes a shared knowledge entry. Private memories remain private.

## How an agent run works

1. The user selects a mission and clicks **Run next task** on one specialist.
2. The browser storage Worker atomically claims one queued task for that agent and selected mission, creates a run record, and sets a recoverable lease. Each agent may have only one non-expired run at a time.
3. The page runtime loads that agent's private workspace context, role instructions, permitted tools, recent private memories, mission evidence, calculations and prior artifacts.
4. Exactly one role-specific, deterministic local tool executes. Its result and arguments are recorded in the tool-invocation ledger and a checkpoint is stored.
5. The existing shared local model receives a bounded prompt and returns a plain JSON response. No structured JSON response mode is requested. Malformed output, unknown evidence IDs, unknown calculations, unsupported tool references or disallowed actions fail closed.
6. The result is persisted with a hash, output artifact, mission references, model ID and inference duration. A private memory note is saved only in that agent's own memory namespace.
7. If the model requests additional review, the task is blocked and a persisted message is sent to Commander. It is not silently marked complete.

A manual click runs at most one task. The background scheduler and automatic worker remain disabled.

## Five roles and their current bounded actions

- **Commander:** uses the same local model to create a draft work breakdown for the selected finance mission. The draft is saved in Commander's private workspace. The user must review it, load the required inputs and queue each task. Commander planning cannot proceed while an open critical Risk Auditor veto exists.
- **Data Scout:** reviews 1–3 public finance source excerpts supplied by the user. Each record must include a claim, HTTPS URL on the official finance-source allowlist, excerpt text, and explicit UTC retrieval timestamp. The app stores the excerpt, source URL, publication/event dates when supplied, retrieval timestamp, freshness and content hash as an unverified lead. This adapter performs no internet search, page fetch, scraper request or external API call.
- **Quant Strategist:** runs one deterministic calculation from supplied inputs: percent change, compound growth, loan payment, risk/reward arithmetic or scenario sensitivity. DarkFinMo independently recomputes the result before it is saved. It is arithmetic, not a forecast or probability estimate.
- **Risk Auditor:** reviews exactly one completed specialist task per run. The local model contributes bounded review notes, but the persistent verifier—not the model—decides the integrity result by checking the result-artifact hash, evidence references and freshness, calculation hashes and independent recalculation. Critical integrity failures create an open critical veto in the risk ledger.
- **UX Intelligence:** reviews 1–20 observations explicitly entered by the user. It does not inspect arbitrary browser tabs, private account data or another agent's memory. Observed defects must be distinguished from hypotheses.

## Mission and permission boundaries

- A task claim is restricted to the selected mission. It cannot silently take queued work from another mission.
- Every agent has a distinct identity, role instructions, permissions, private memory namespace and workspace.
- Data Scout, Quant Strategist, Risk Auditor and UX Intelligence use only their designated allowlisted tool. No model-generated arbitrary tool names are executed.
- Evidence/calculation IDs in final outputs must exist in the current mission's ledger.
- Risk Auditor alone can verify completed specialist artifacts. Commander cannot close, overwrite or bypass an open critical veto.
- A failed tool or invalid model output is written to the failure/run ledger; a task is not labelled complete when the model call fails.
- No trade/order placement, broker connection, private-account access, credential access, shell, terminal, arbitrary code execution, permission change, package installation, worker enablement, secret change or production deployment is available to these agents.

## Local model and device limits

The currently approved starter model is a small 360M-parameter browser model. It can provide basic task summaries, but it is not assumed to be finance-grade, factually reliable or capable of strong quantitative reasoning. The deterministic calculator and Risk Auditor checks are intentionally separate from its prose. The model is downloaded and cached by the browser model loader; once cached, inference is local. The current task tools do not call a remote AI endpoint.

Different agents may have active task runs at the same time, but the shared model serializes generation requests. This is deliberate; five simultaneous copies/decoders of the model are not started on a mobile device.

## Storage and recovery

Task claims, run records, checkpoints, tool invocations, artifacts, calculations, evidence, verifications, vetoes and private memories are persisted in the Agent OS browser IndexedDB database. The lease recovers an abandoned task after expiry. The coordination bridge remains in its own separate IndexedDB database; Entity Core remains in its own separate database.

Browser storage is local to the current origin and browser profile, not synchronized across devices. Users should not clear site data before exporting important records. IndexedDB durability is browser-managed and is not a guarantee against every device/storage failure.

## Verification and remaining acceptance

Automated regression coverage checks role-to-tool mapping, JSON response validation, deterministic calculations, user-supplied source boundaries, mission-scoped claims, no-network runtime wiring, shared-model injection, task/run persistence, Commander plan-only behaviour and the Risk Auditor veto boundary.

A passing CI/Render build does not prove that the user has loaded the model on their phone, accepted a live browser task, or verified the cross-workspace experience. Physical Android Chrome performance, low-memory recovery, model latency, and visual acceptance remain separate checks.

The app continues to distinguish model self-reported confidence from measured forecasting accuracy. No claim of profitable forecasting, verified investment advice or autonomous trading is made by this phase.
